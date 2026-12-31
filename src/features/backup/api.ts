import { strToU8, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

import { unwrap, UserFacingError } from '@/lib/errors';
import { db } from '@/lib/supabase';

import { MANIFEST, openBackup, readme, README, sha256Hex, SIGNATURE, type Manifest, type OpenedBackup } from './archive';

// Download: the server supplies each chat and signs the contents list; the ZIP is
// built here because Edge Functions can't hold or hash large files. Files come
// through short-lived links that work only while this person's audited backup is open.

export type Progress = (text: string) => void;
export type BackupResult = { complete: boolean; missing: number; fileName: string; chats: number; messages: number };

const BUCKET = 'chat-files';

async function fetchFile(url: string): Promise<Uint8Array | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url);
      if (res.ok) return new Uint8Array(await res.arrayBuffer());
    } catch {
      // try once more, then report it as missing
    }
  }
  return null;
}

export async function downloadBackup(onProgress: Progress): Promise<BackupResult> {
  const begun = unwrap(await db().rpc('chat_backup_begin')) as unknown as { backup_id: string; chats: string[] };
  const parts: BlobPart[] = [];
  const zip = new Zip((err, chunk) => {
    if (err) throw err;
    // A small Blob per chunk lets the browser keep a large backup on disk.
    parts.push(new Blob([chunk as BlobPart]));
  });
  const addText = (name: string, text: string) => {
    const f = new ZipDeflate(name, { level: 6 });
    zip.add(f);
    f.push(strToU8(text), true);
  };

  const paths = new Map<string, number>();
  for (let i = 0; i < begun.chats.length; i++) {
    onProgress(`Saving chat ${i + 1} of ${begun.chats.length}…`);
    const id = begun.chats[i];
    const r = unwrap(await db().rpc('chat_backup_chat', { p_backup: begun.backup_id, p_chat: id })) as unknown as {
      json: string;
      sha256: string;
    };
    if ((await sha256Hex(r.json)) !== r.sha256) throw new UserFacingError('A chat changed while it was being saved. Please try again.');
    addText(`chats/${id}.json`, r.json);
    for (const m of (JSON.parse(r.json) as { messages: { attachment_path: string | null }[] }).messages) {
      if (m.attachment_path) paths.set(m.attachment_path, 0);
    }
  }

  const delivered: { storage_path: string; sha256: string; size: number }[] = [];
  const all = [...paths.keys()];
  for (let i = 0; i < all.length; i++) {
    onProgress(`Saving file ${i + 1} of ${all.length}…`);
    const { data } = await db().storage.from(BUCKET).createSignedUrl(all[i], 3600);
    const bytes = data?.signedUrl ? await fetchFile(data.signedUrl) : null;
    if (!bytes) continue; // the server lists anything undelivered as missing
    const f = new ZipPassThrough(`attachments/${all[i]}`);
    zip.add(f);
    f.push(bytes, true);
    delivered.push({ storage_path: all[i], sha256: await sha256Hex(bytes), size: bytes.length });
  }

  onProgress('Finishing…');
  const done = unwrap(await db().rpc('chat_backup_finish', { p_backup: begun.backup_id, p_attachments: delivered })) as unknown as {
    manifest: string;
    signature: string;
  };
  const manifest = JSON.parse(done.manifest) as Manifest;
  addText(MANIFEST, done.manifest);
  addText(SIGNATURE, done.signature);
  addText(README, readme(manifest));
  zip.end();

  const fileName = `daymark-chat-backup-${manifest.exported_at.slice(0, 10)}${manifest.complete ? '' : '-incomplete'}.zip`;
  const url = URL.createObjectURL(new Blob(parts, { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  // Not straight away: the browser is still reading it for the download.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return {
    complete: manifest.complete,
    missing: manifest.missing_attachments.length,
    fileName,
    chats: manifest.counts.chats,
    messages: manifest.counts.messages,
  };
}

export type RestorePreview = {
  backup_id: string;
  exported_at: string;
  complete: boolean;
  total: number;
  to_add: number;
  already_here: number;
  skipped_removed_people: number;
  removed_people: string[];
  deleted_on_purpose: number;
  files_to_upload: string[];
  messages_without_file: number;
  chats: { id: string; name: string; is_new: boolean; to_add: number }[];
};

export type PreparedRestore = { restoreId: string; preview: RestorePreview; backup: OpenedBackup };

/** Validates the file, stages it on the server and returns the preview. Changes no chat data. */
export async function prepareRestore(file: { arrayBuffer: () => Promise<ArrayBuffer> }, onProgress: Progress): Promise<PreparedRestore> {
  onProgress('Checking the file…');
  const backup = await openBackup(new Uint8Array(await file.arrayBuffer()));
  const restoreId = unwrap(await db().rpc('chat_restore_begin', { p_manifest: backup.manifestText, p_signature: backup.signature }));
  try {
    for (let i = 0; i < backup.chats.length; i++) {
      onProgress(`Checking chat ${i + 1} of ${backup.chats.length}…`);
      unwrap(await db().rpc('chat_restore_stage', { p_restore: restoreId, p_chat: backup.chats[i].id, p_json: backup.chats[i].json }));
    }
    const preview = unwrap(await db().rpc('chat_restore_preview', { p_restore: restoreId })) as unknown as RestorePreview;
    // A damaged file would stop the restore later, so say so before the preview.
    for (const path of preview.files_to_upload) await backup.readAttachment(path);
    return { restoreId, preview, backup };
  } catch (e) {
    await cancelRestore(restoreId).catch(() => undefined);
    throw e;
  }
}

/** Puts back missing files, then adds the messages in one step. A failure leaves chats as they were. */
export async function applyRestore(p: PreparedRestore, onProgress: Progress) {
  const uploaded: string[] = [];
  try {
    for (let i = 0; i < p.preview.files_to_upload.length; i++) {
      onProgress(`Putting back file ${i + 1} of ${p.preview.files_to_upload.length}…`);
      const path = p.preview.files_to_upload[i];
      const bytes = await p.backup.readAttachment(path);
      const { error } = await db()
        .storage.from(BUCKET)
        .upload(path, bytes, { contentType: mimeFor(path), upsert: false });
      if (error) throw new UserFacingError(`A file couldn't be put back: ${error.message}`);
      uploaded.push(path);
    }
    onProgress('Adding messages…');
    return unwrap(await db().rpc('chat_restore_apply', { p_restore: p.restoreId, p_confirm: 'RESTORE' })) as unknown as {
      messages: number;
      chats: number;
    };
  } catch (e) {
    if (uploaded.length) await db().storage.from(BUCKET).remove(uploaded);
    throw e;
  }
}

export async function cancelRestore(restoreId: string) {
  unwrap(await db().rpc('chat_restore_cancel', { p_restore: restoreId }));
}

export async function undoRestore(restoreId: string) {
  const r = unwrap(await db().rpc('chat_restore_undo', { p_restore: restoreId })) as unknown as { messages: number; files: string[] };
  if (r.files.length) {
    const { error } = await db().storage.from(BUCKET).remove(r.files);
    if (error) console.warn('[daymark] could not remove restored files', error.message);
  }
  return r;
}

export async function lastRestore() {
  return unwrap(await db().rpc('chat_restore_last')) as unknown as {
    id: string;
    applied_at: string;
    result: { messages: number; chats: number };
  } | null;
}

const MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  pdf: 'application/pdf',
  txt: 'text/plain',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};

/** Storage's own list of allowed types still decides; an unknown one is refused there. */
export function mimeFor(path: string): string {
  return MIME[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';
}

import { strFromU8, strToU8, unzipSync } from 'fflate';

import { UserFacingError } from '@/lib/errors';

// The ZIP format (documented in docs/CHAT_BACKUP.md) and the checks a file must
// pass before anything is sent to the server. The server re-checks the chats and
// the signature; these catch damaged or hostile files early, without inflating them.

export const LIMITS = {
  zipBytes: 1024 * 1024 * 1024, // 1 GB: what a browser can safely hold in memory
  entries: 50_000,
  jsonBytes: 200 * 1024 * 1024,
  attachmentBytes: 10 * 1024 * 1024, // same as the chat-files bucket
  totalBytes: 2 * 1024 * 1024 * 1024,
  ratio: 1000, // a real chat compresses far less; a ZIP bomb far more
};

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const CHAT_FILE = new RegExp(`^chats/${UUID}\\.json$`);
const ATTACHMENT_FILE = new RegExp(`^attachments/${UUID}/${UUID}/[A-Za-z0-9._-]{1,120}$`);

export const MANIFEST = 'manifest.json';
export const SIGNATURE = 'manifest.sig';
export const README = 'README.txt';

export type ManifestChat = { id: string; file: string; sha256: string; bytes: number; messages: number };
export type ManifestFile = { path: string; storage_path: string; sha256: string; size: number };
export type Manifest = {
  format: string;
  version: number;
  backup_id: string;
  organization_id: string;
  organization_name?: string;
  exported_at: string;
  complete: boolean;
  counts: { chats: number; messages: number; attachments: number };
  chats: ManifestChat[];
  attachments: ManifestFile[];
  missing_attachments: string[];
};

const bad = (msg: string) => new UserFacingError(msg);
const NOT_BACKUP = "This file isn't a Daymark chat backup.";

export const readme = (m: { exported_at: string; organization_name?: string; complete: boolean }) =>
  `Daymark chat backup${m.organization_name ? ` of ${m.organization_name}` : ''}
Made on ${m.exported_at}. ${m.complete ? 'Complete.' : 'INCOMPLETE: some files could not be saved; see missing_attachments in manifest.json.'}

manifest.json   Contents list: version, workspace, counts and a SHA-256 checksum of every file.
manifest.sig    Signature of manifest.json. A changed file can't be restored.
chats/*.json    One file per chat: its details, members and messages, oldest first.
attachments/    Files sent in chats.

Passwords, PINs, biometric registrations, sessions, roles and permissions are never included.
Keep this file safe: it contains your team's private conversations.
`;

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? strToU8(data) : data;
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Looks at every entry's name and declared size before inflating anything, and
 * refuses the whole archive at the first thing that doesn't belong.
 */
function checkEntries(zip: Uint8Array) {
  let entries = 0;
  let total = 0;
  const seen = new Set<string>();
  unzipSync(zip, {
    filter: (f) => {
      entries += 1;
      total += f.originalSize;
      if (entries > LIMITS.entries || total > LIMITS.totalBytes) throw bad('This backup is too large to open here.');
      const isChat = CHAT_FILE.test(f.name);
      if (!isChat && !ATTACHMENT_FILE.test(f.name) && f.name !== MANIFEST && f.name !== SIGNATURE && f.name !== README) {
        throw bad('This file contains something a Daymark backup never does, so it was refused.');
      }
      if (seen.has(f.name)) throw bad('This file lists the same item twice, so it was refused.');
      seen.add(f.name);
      if (f.originalSize > (ATTACHMENT_FILE.test(f.name) ? LIMITS.attachmentBytes : LIMITS.jsonBytes)) {
        throw bad('A file inside this backup is larger than Daymark allows.');
      }
      if (f.size > 0 && f.originalSize / f.size > LIMITS.ratio)
        throw bad('This file looks unsafe (it expands too much), so it was refused.');
      return false; // nothing is inflated in this pass
    },
  });
  return seen;
}

function readEntries(zip: Uint8Array, names: Set<string>): Record<string, Uint8Array> {
  try {
    return unzipSync(zip, { filter: (f) => names.has(f.name) });
  } catch {
    throw bad('This backup is damaged, so it can’t be restored.');
  }
}

export type OpenedBackup = {
  manifest: Manifest;
  manifestText: string;
  signature: string;
  chats: { id: string; json: string }[];
  /** A file from the backup, checked against its signed checksum. */
  readAttachment: (storagePath: string) => Promise<Uint8Array>;
};

/** Everything that can be checked without the server. Throws a readable reason. */
export async function openBackup(zip: Uint8Array): Promise<OpenedBackup> {
  if (zip.length > LIMITS.zipBytes) throw bad('This backup is too large to open here (over 1 GB).');
  let names: Set<string>;
  try {
    names = checkEntries(zip);
  } catch (e) {
    if (e instanceof UserFacingError) throw e;
    throw bad(NOT_BACKUP); // not a ZIP, or a damaged one
  }
  if (!names.has(MANIFEST) || !names.has(SIGNATURE)) throw bad(NOT_BACKUP);

  let manifestText: string;
  let signature: string;
  let manifest: Manifest;
  try {
    const head = readEntries(zip, new Set([MANIFEST, SIGNATURE]));
    manifestText = strFromU8(head[MANIFEST]);
    signature = strFromU8(head[SIGNATURE]).trim();
    manifest = JSON.parse(manifestText) as Manifest;
  } catch {
    throw bad(NOT_BACKUP);
  }
  if (manifest.format !== 'daymark-chat-backup' || !Array.isArray(manifest.chats) || !Array.isArray(manifest.attachments))
    throw bad(NOT_BACKUP);
  if (manifest.version !== 1) throw bad("This backup was made by a version of Daymark that can't be restored here.");

  // The archive must hold exactly what its contents list says.
  const listed = new Set([MANIFEST, SIGNATURE, README, ...manifest.chats.map((c) => c.file), ...manifest.attachments.map((a) => a.path)]);
  for (const c of manifest.chats) if (!names.has(c.file)) throw bad('This backup is incomplete: a chat is missing from it.');
  for (const a of manifest.attachments) if (!names.has(a.path)) throw bad('This backup is incomplete: a file is missing from it.');
  for (const n of names)
    if (!listed.has(n)) throw bad('This backup contains something its contents list doesn’t mention, so it was refused.');
  if (manifest.counts?.chats !== manifest.chats.length || manifest.counts?.attachments !== manifest.attachments.length) {
    throw bad('This backup’s record counts don’t add up.');
  }

  const files = readEntries(zip, new Set(manifest.chats.map((c) => c.file)));
  const chats: OpenedBackup['chats'] = [];
  let messages = 0;
  for (const c of manifest.chats) {
    const bytes = files[c.file];
    if ((await sha256Hex(bytes)) !== c.sha256) throw bad('A chat in this backup is damaged: its checksum doesn’t match.');
    const json = strFromU8(bytes);
    const doc = JSON.parse(json) as { messages: unknown[] };
    if (doc.messages.length !== c.messages) throw bad('A chat in this backup has the wrong number of messages.');
    messages += c.messages;
    chats.push({ id: c.id, json });
  }
  if (messages !== manifest.counts.messages) throw bad('This backup’s record counts don’t add up.');

  return {
    manifest,
    manifestText,
    signature,
    chats,
    readAttachment: async (storagePath) => {
      const entry = manifest.attachments.find((a) => a.storage_path === storagePath);
      if (!entry) throw bad('A file needed for this restore isn’t in the backup.');
      const bytes = readEntries(zip, new Set([entry.path]))[entry.path];
      if (!bytes || (await sha256Hex(bytes)) !== entry.sha256) throw bad('A file in this backup is damaged: its checksum doesn’t match.');
      return bytes;
    },
  };
}

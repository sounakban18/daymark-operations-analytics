import { useQuery } from '@tanstack/react-query';
import * as DocumentPicker from 'expo-document-picker';

import { UserFacingError } from '@/lib/errors';
import { uuid4 } from '@/lib/a11y';
import { db } from '@/lib/supabase';

import { contentMatchesType, detectPictureType } from './fileContent';
import { canOptimize, optimizeImage } from './imageOptimizer';

// Chat attachments live in the private "chat-files" bucket under
// "<group id>/<random id>/<safe name>". Storage policies allow uploads only by
// people who can send in that chat and reads only by people who can read it;
// the bucket itself also enforces the size limit and this exact type list.

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** Images may start larger because they're optimized first. What gets stored still has to fit the limit above. */
export const MAX_IMAGE_PICK_BYTES = 25 * 1024 * 1024;

const TYPES: Record<string, { label: string; ext: string[]; image?: boolean }> = {
  'image/jpeg': { label: 'JPG image', ext: ['jpg', 'jpeg'], image: true },
  'image/png': { label: 'PNG image', ext: ['png'], image: true },
  'image/webp': { label: 'WebP image', ext: ['webp'], image: true },
  'image/gif': { label: 'GIF image', ext: ['gif'], image: true },
  'application/pdf': { label: 'PDF', ext: ['pdf'] },
  'text/plain': { label: 'Text file', ext: ['txt'] },
  'text/csv': { label: 'CSV file', ext: ['csv'] },
  'application/msword': { label: 'Word document', ext: ['doc'] },
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': { label: 'Word document', ext: ['docx'] },
  'application/vnd.ms-excel': { label: 'Excel sheet', ext: ['xls'] },
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': { label: 'Excel sheet', ext: ['xlsx'] },
  'application/vnd.ms-powerpoint': { label: 'PowerPoint', ext: ['ppt'] },
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': { label: 'PowerPoint', ext: ['pptx'] },
};
export const ALLOWED_TYPES = Object.keys(TYPES);

const extOf = (name: string) => (/\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1] ?? '').toLowerCase();

/** Browsers/phones sometimes omit or generalize the type; fall back to the extension. */
export function resolveType(name: string, mimeType?: string | null): string | null {
  if (mimeType && TYPES[mimeType]) return mimeType;
  const ext = extOf(name);
  return Object.entries(TYPES).find(([, t]) => t.ext.includes(ext))?.[0] ?? null;
}

export const isImageType = (type?: string | null) => !!type && !!TYPES[type]?.image;
export const typeLabel = (type?: string | null) => (type && TYPES[type]?.label) || 'File';

export function formatBytes(n?: number | null) {
  if (!n) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Reasons a file can't be sent, in plain words (null = fine). */
export function validateAttachment(f: { name: string; size?: number | null; mimeType?: string | null }): string | null {
  const type = resolveType(f.name, f.mimeType);
  if (!type) return 'This file type can’t be sent. Use a PDF, image (JPG, PNG, WebP, GIF), Word, Excel, PowerPoint, text or CSV file.';
  if (f.size === 0) return 'This file is empty.';
  if (canOptimize(type)) {
    return f.size && f.size > MAX_IMAGE_PICK_BYTES ? `This image is ${formatBytes(f.size)}. Images can be up to 25 MB.` : null;
  }
  if (f.size && f.size > MAX_ATTACHMENT_BYTES) return `This file is ${formatBytes(f.size)}. Files can be up to 10 MB.`;
  return null;
}

/** "saved 46%", only when optimizing actually made the file smaller. */
export function savingLabel(a: { size: number; originalSize?: number }): string {
  return a.originalSize && a.originalSize > a.size ? `saved ${Math.round((1 - a.size / a.originalSize) * 100)}%` : '';
}

/** Storage-safe name that keeps the extension: "Q3 plan (v2).pdf" → "Q3_plan_v2.pdf". */
export function safeFileName(name: string, type: string): string {
  const ext = extOf(name) || TYPES[type]?.ext[0] || 'bin';
  const base = name
    .replace(/\.[A-Za-z0-9]{1,8}$/, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^[._]+|[._]+$/g, '')
    .slice(0, 100);
  return `${base || 'file'}.${ext}`;
}

export type PickedFile = { name: string; size: number | null; type: string; uri: string; file?: File };
export type Attachment = { path: string; name: string; type: string; size: number; originalSize?: number };

/** Opens the system file picker. Returns null when cancelled; throws a readable error when the file isn't allowed. */
export async function pickAttachment(): Promise<PickedFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: ALLOWED_TYPES, copyToCacheDirectory: true, multiple: false });
  if (res.canceled || !res.assets?.length) return null;
  const a = res.assets[0];
  const problem = validateAttachment({ name: a.name, size: a.size, mimeType: a.mimeType });
  if (problem) throw new UserFacingError(problem);
  return { name: a.name, size: a.size ?? null, type: resolveType(a.name, a.mimeType)!, uri: a.uri, file: a.file };
}

export async function uploadAttachment(groupId: string, f: PickedFile, onStage?: (stage: string) => void): Promise<Attachment> {
  const original = f.file ? new Uint8Array(await f.file.arrayBuffer()) : new Uint8Array(await (await fetch(f.uri)).arrayBuffer());
  const problem = validateAttachment({ name: f.name, size: original.byteLength, mimeType: f.type });
  if (problem) throw new UserFacingError(problem);
  // A picture with the wrong extension is still that picture. Anything else has to be what it claims.
  const type = (isImageType(f.type) && detectPictureType(original)) || f.type;
  if (!contentMatchesType(original, type))
    throw new UserFacingError(`This file doesn’t match its type (${typeLabel(type)}). It may be damaged or have the wrong extension.`);
  if (canOptimize(type)) onStage?.('Optimizing…');
  const out = await optimizeImage({ bytes: original, type, name: f.name, uri: f.uri }, MAX_ATTACHMENT_BYTES);
  const size = out.bytes.byteLength;
  if (size > MAX_ATTACHMENT_BYTES)
    throw new UserFacingError(`This image is still ${formatBytes(size)} after optimizing. Files can be up to 10 MB.`);
  onStage?.('Uploading…');
  const path = `${groupId}/${uuid4()}/${safeFileName(out.name, out.type)}`;
  const { error } = await db()
    .storage.from('chat-files')
    .upload(path, out.bytes, {
      contentType: out.type,
      upsert: false,
      metadata: { original_size: original.byteLength, original_type: type },
    });
  if (error) {
    console.error('[daymark] attachment upload failed', error);
    const msg = String((error as { message?: string }).message ?? '');
    if (/size|too large|413/i.test(msg)) throw new UserFacingError('This file is too large. Files can be up to 10 MB.', { cause: error });
    if (/mime|type/i.test(msg)) throw new UserFacingError('This file type can’t be sent.', { cause: error });
    if (/row-level|policy|unauthor|403/i.test(msg))
      throw new UserFacingError("You can't send files in this chat. Ask your administrator if you need to.", { cause: error });
    throw new UserFacingError("The file couldn't be uploaded. Check your connection and try again.", { cause: error });
  }
  return { path, name: out.name.slice(0, 200), type: out.type, size, originalSize: original.byteLength };
}

/** Best-effort clean-up of an upload that was never sent (Storage only allows this for unsent files). */
export async function discardUpload(path: string) {
  await db()
    .storage.from('chat-files')
    .remove([path])
    .catch(() => undefined);
}

/** Short-lived link; Storage only signs it if you can read the chat. */
export function useAttachmentUrl(path: string | null | undefined) {
  return useQuery({
    queryKey: ['attachment-url', path],
    enabled: !!path,
    staleTime: 50 * 60_000,
    queryFn: async () => {
      const { data, error } = await db().storage.from('chat-files').createSignedUrl(path!, 3600);
      if (error) throw error;
      return data.signedUrl;
    },
  });
}

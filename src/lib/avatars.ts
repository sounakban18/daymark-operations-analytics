import { uuid4 } from './a11y';
import { supabase } from './supabase';

export const AVATAR_BUCKET = 'avatars';
export const AVATAR_MAX_BYTES = 5 * 1024 * 1024;
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AvatarType = (typeof AVATAR_TYPES)[number];
const EXT: Record<AvatarType, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/** Public URL for a stored photo path (bucket is public; see SECURITY_MODEL.md). */
export function avatarUrl(path: string | null | undefined): string | null {
  if (!path || !supabase) return null;
  return supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Sniff the real file type from its first bytes; never trust the extension or MIME alone. */
export function detectImageType(bytes: Uint8Array): AvatarType | null {
  const b = bytes;
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (
    b.length >= 8 &&
    b[0] === 0x89 &&
    b[1] === 0x50 &&
    b[2] === 0x4e &&
    b[3] === 0x47 &&
    b[4] === 0x0d &&
    b[5] === 0x0a &&
    b[6] === 0x1a &&
    b[7] === 0x0a
  )
    return 'image/png';
  if (b.length >= 12 && String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP')
    return 'image/webp';
  return null;
}

/** Validates size + real type. Returns a user-facing error, or the detected type. */
export function validateAvatarBytes(bytes: Uint8Array): { type: AvatarType } | { error: string } {
  if (bytes.byteLength > AVATAR_MAX_BYTES) return { error: 'That photo is larger than 5 MB. Choose a smaller one.' };
  if (bytes.byteLength === 0) return { error: 'That file is empty.' };
  const type = detectImageType(bytes);
  if (!type) return { error: 'Use a JPEG, PNG or WebP image.' };
  return { type };
}

/** "<userId>/<random>.<ext>": scoped to the owner, versioned so caches never serve a stale photo. */
export function newAvatarPath(userId: string, type: AvatarType): string {
  return `${userId}/${uuid4().replace(/-/g, '')}.${EXT[type]}`;
}

/** Only ever delete files inside the caller's own folder. */
export function isOwnAvatarPath(path: string | null | undefined, userId: string): path is string {
  return !!path && path.startsWith(`${userId}/`) && !path.includes('..');
}

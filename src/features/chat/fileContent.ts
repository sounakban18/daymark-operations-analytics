import { detectImageType } from '@/lib/avatars';

// What a file really is, judged by its own bytes. The name and the type a device
// reports can both be wrong. This runs on the sender's device, so it protects
// people from mistakes and disguised files, not from someone bypassing the app.

// Word, Excel and PowerPoint before 2007, and password-protected newer ones.
const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ZIP = [0x50, 0x4b, 0x03, 0x04];
const OOXML_FOLDER: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'word/',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xl/',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'ppt/',
};

const startsWith = (b: Uint8Array, signature: number[]) => signature.every((v, i) => b[i] === v);
const ascii = (b: Uint8Array, from: number, to: number) => String.fromCharCode(...b.subarray(from, to));

export function detectPictureType(b: Uint8Array): string | null {
  const gif = ascii(b, 0, 6);
  return detectImageType(b) ?? (gif === 'GIF87a' || gif === 'GIF89a' ? 'image/gif' : null);
}

function looksLikeText(b: Uint8Array): boolean {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true; // UTF-16 has zero bytes by design
  return !b.subarray(0, 64 * 1024).includes(0);
}

/**
 * Reads only the archive's table of contents and inflates nothing, so a hostile
 * archive costs nothing. Written out because fflate would add about 11 KB to every first load.
 */
function zipHasFolder(b: Uint8Array, folder: string): boolean {
  if (!startsWith(b, ZIP) || b.length < 22) return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  // The end record sits at the very end, followed only by an optional comment of up to 64 KB.
  let end = b.length - 22;
  const stop = Math.max(0, end - 0xffff);
  while (end >= stop && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < stop) return false;
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0 && at + 46 <= b.length; left--) {
    if (view.getUint32(at, true) !== 0x02014b50) return false;
    const nameLength = view.getUint16(at + 28, true);
    if (ascii(b, at + 46, at + 46 + nameLength).startsWith(folder)) return true;
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return false;
}

/** True when the bytes are what `type` says they are. */
export function contentMatchesType(b: Uint8Array, type: string): boolean {
  if (type.startsWith('image/')) return detectPictureType(b) === type;
  if (type === 'application/pdf') return ascii(b, 0, 1024).includes('%PDF-');
  if (type === 'text/plain' || type === 'text/csv') return looksLikeText(b);
  if (OOXML_FOLDER[type]) return startsWith(b, OLE2) || zipHasFolder(b, OOXML_FOLDER[type]);
  if (type === 'application/msword') return startsWith(b, OLE2) || ascii(b, 0, 5) === '{\\rtf';
  if (type === 'application/vnd.ms-excel' || type === 'application/vnd.ms-powerpoint') return startsWith(b, OLE2);
  return false;
}

/** Re-encoding keeps only the first frame, so animated pictures must be left alone. */
export function isAnimated(b: Uint8Array, type: string): boolean {
  if (type === 'image/gif') return true;
  if (type === 'image/webp') return ascii(b, 12, 16) === 'VP8X' && (b[20] & 0x02) !== 0;
  if (type !== 'image/png') return false;
  // PNG is a list of chunks. The animation chunk, if there is one, comes before the first image data.
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 8 <= b.length; at += 12 + view.getUint32(at)) {
    const chunk = ascii(b, at + 4, at + 8);
    if (chunk === 'acTL') return true;
    if (chunk === 'IDAT') return false;
  }
  return false;
}

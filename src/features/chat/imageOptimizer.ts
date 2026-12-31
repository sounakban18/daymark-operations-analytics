import { encodeImage, type EncodeInput, type EncodeOptions } from './encodeImage';
import { detectPictureType, isAnimated } from './fileContent';

// Pictures are made smaller on the sender's device before upload. Documents are
// never changed: docs/PRODUCTION_READINESS_AND_MEDIA_OPTIMIZATION_AUDIT.md (section 3)
// has the measurements behind these settings, so re-measure there if they change.
export const IMAGE_SETTINGS = {
  jpegQuality: 0.85,
  webpQuality: 0.9,
  maxEdge: 4096, // iPhone browsers can't draw a much larger canvas
  minSaving: 0.1, // Below this, the original is kept. It also stops our own output being recompressed if uploaded again.
  minBytes: 100 * 1024, // Small pictures have too little to gain
};

// PNG becomes WebP because canvas PNG output grew in every test and JPEG would lose transparency.
const TARGET: Record<string, string> = { 'image/jpeg': 'image/jpeg', 'image/png': 'image/webp', 'image/webp': 'image/webp' };
const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/webp': 'webp' };

export const canOptimize = (type: string) => !!TARGET[type];

type Encode = (f: EncodeInput, o: EncodeOptions) => Promise<Uint8Array | null>;
export type OptimizeInput = EncodeInput & { name: string };
export type Optimized = { bytes: Uint8Array; type: string; name: string };

/** Returns a smaller version, or the untouched original when optimizing is unsafe or isn't worth it. */
export async function optimizeImage(f: OptimizeInput, storedLimit: number, encode: Encode = encodeImage): Promise<Optimized> {
  const original = { bytes: f.bytes, type: f.type, name: f.name };
  const type = TARGET[f.type];
  const before = f.bytes.byteLength;
  if (!type || before < IMAGE_SETTINGS.minBytes || isAnimated(f.bytes, f.type)) return original;
  const quality = type === 'image/jpeg' ? IMAGE_SETTINGS.jpegQuality : IMAGE_SETTINGS.webpQuality;
  let bytes: Uint8Array | null;
  try {
    bytes = await encode(f, { type, quality, maxEdge: IMAGE_SETTINGS.maxEdge });
  } catch (e) {
    // Can't be decoded, or the device ran out of memory. The size check after this still applies.
    console.warn('[daymark] image kept as it is', e);
    return original;
  }
  // A browser that can't write this format silently hands back a different one (Safari and WebP).
  if (!bytes || detectPictureType(bytes) !== type) return original;
  const after = bytes.byteLength;
  const worthIt = after <= before * (1 - IMAGE_SETTINGS.minSaving) || (before > storedLimit && after < before);
  if (!worthIt) return original;
  const name = type === f.type ? f.name : `${f.name.replace(/\.[A-Za-z0-9]{1,8}$/, '')}.${EXTENSION[type]}`;
  return { bytes, type, name };
}

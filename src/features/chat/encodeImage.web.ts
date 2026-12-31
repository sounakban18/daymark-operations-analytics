// Web: the browser's own canvas, which draws straight to the final size and applies
// photo rotation while decoding. Expo's web version first draws at full size, which
// iPhone browsers can't do for large photos, and it resizes on the main thread.
export type EncodeInput = { bytes: Uint8Array; type: string; uri: string };
export type EncodeOptions = { type: string; quality: number; maxEdge: number };

export async function encodeImage(f: EncodeInput, o: EncodeOptions): Promise<Uint8Array | null> {
  const bitmap = await createImageBitmap(new Blob([f.bytes as BlobPart], { type: f.type }));
  const scale = Math.min(1, o.maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, o.type, o.quality));
  canvas.width = canvas.height = 0; // Frees the memory now rather than whenever the browser gets to it
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}

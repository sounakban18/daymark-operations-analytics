// Native: Expo's image module. The web version is in encodeImage.web.ts.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

export type EncodeInput = { bytes: Uint8Array; type: string; uri: string };
export type EncodeOptions = { type: string; quality: number; maxEdge: number };

export async function encodeImage(f: EncodeInput, o: EncodeOptions): Promise<Uint8Array | null> {
  const context = ImageManipulator.manipulate(f.uri);
  const full = await context.renderAsync();
  const tooBig = Math.max(full.width, full.height) > o.maxEdge;
  if (tooBig) context.resize(full.width >= full.height ? { width: o.maxEdge } : { height: o.maxEdge });
  const image = tooBig ? await context.renderAsync() : full;
  const saved = await image.saveAsync({ format: o.type === 'image/webp' ? SaveFormat.WEBP : SaveFormat.JPEG, compress: o.quality });
  const bytes = new Uint8Array(await (await fetch(saved.uri)).arrayBuffer());
  image.release();
  full.release();
  context.release();
  return bytes;
}

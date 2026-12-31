import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { AVATAR_BUCKET, AVATAR_MAX_BYTES, isOwnAvatarPath, newAvatarPath, validateAvatarBytes, type AvatarType } from '@/lib/avatars';
import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';

export type PickedPhoto = { previewUri: string; bytes: Uint8Array; type: AvatarType; release: () => void };
export type PickResult = { photo: PickedPhoto } | { error: string } | null; // null = cancelled

const OUTPUT = 512; // square output size in px

/** Web: center-crop to a square and re-encode as JPEG (also strips metadata). */
async function squareJpegWeb(file: Blob): Promise<Uint8Array> {
  const bitmap = await createImageBitmap(file);
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = OUTPUT;
  canvas.height = OUTPUT;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Your browser could not process this image.');
  ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, OUTPUT, OUTPUT);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Your browser could not process this image.');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Opens the platform picker. Cancelling returns null and changes nothing. */
export async function pickPhoto(): Promise<PickResult> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: Platform.OS !== 'web', // native crop UI; web is cropped below
    aspect: [1, 1],
    quality: 0.85,
  });
  if (res.canceled || !res.assets?.length) return null;
  const asset = res.assets[0];
  if (asset.fileSize && asset.fileSize > AVATAR_MAX_BYTES) return { error: 'That photo is larger than 5 MB. Choose a smaller one.' };
  try {
    if (Platform.OS === 'web') {
      if (!asset.file) return { error: 'Could not read that file.' };
      // Validate the ORIGINAL bytes (real type + size) before decoding.
      const original = new Uint8Array(await asset.file.arrayBuffer());
      const check = validateAvatarBytes(original);
      if ('error' in check) return check;
      const bytes = await squareJpegWeb(asset.file);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
      return { photo: { previewUri: url, bytes, type: 'image/jpeg', release: () => URL.revokeObjectURL(url) } };
    }
    const bytes = new Uint8Array(await (await fetch(asset.uri)).arrayBuffer());
    const check = validateAvatarBytes(bytes);
    if ('error' in check) return check;
    return { photo: { previewUri: asset.uri, bytes, type: check.type, release: () => undefined } };
  } catch {
    return { error: "That image couldn't be read. Try a different JPEG, PNG or WebP file." };
  }
}

/** Upload → point profile at it → delete the previous file. Never leaves the profile broken. */
export function useProfilePhoto(userId: string, currentPath: string | null | undefined) {
  const qc = useQueryClient();
  // Avatars appear in many queries (messages, tasks, members), so refresh them all.
  const refresh = () => qc.invalidateQueries();
  const bucket = () => db().storage.from(AVATAR_BUCKET);

  const save = useMutation({
    mutationFn: async (photo: PickedPhoto) => {
      const path = newAvatarPath(userId, photo.type);
      const up = await bucket().upload(path, photo.bytes, { contentType: photo.type, upsert: false, cacheControl: '31536000' });
      if (up.error) throw up.error;
      const res = await db().from('profiles').update({ avatar_path: path }).eq('id', userId).select('id').single();
      if (res.error) {
        await bucket().remove([path]); // roll back: keep the old photo intact
        throw res.error;
      }
      if (isOwnAvatarPath(currentPath, userId) && currentPath !== path) {
        const { error } = await bucket().remove([currentPath]);
        if (error) console.warn('Old profile photo could not be removed', error.message);
      }
    },
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: async () => {
      unwrap(await db().from('profiles').update({ avatar_path: null }).eq('id', userId).select('id').single());
      if (isOwnAvatarPath(currentPath, userId)) {
        const { error } = await bucket().remove([currentPath]);
        if (error) console.warn('Profile photo file could not be removed', error.message);
      }
    },
    onSuccess: refresh,
  });

  return { save, remove };
}

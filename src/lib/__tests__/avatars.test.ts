import { readFileSync } from 'fs';
import { join } from 'path';

import { detectImageType, isOwnAvatarPath, newAvatarPath, validateAvatarBytes } from '../avatars';

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const WEBP = new Uint8Array(
  [...'RIFF']
    .map((c) => c.charCodeAt(0))
    .concat(
      [0, 0, 0, 0],
      [...'WEBP'].map((c) => c.charCodeAt(0)),
    ),
);
const SVG = new Uint8Array([...'<svg xmlns="http://www.w3.org/2000/svg">'].map((c) => c.charCodeAt(0)));
const UID = '5a71202c-f5e6-45d9-96f2-9dbd02aa1b45';

describe('profile photo validation', () => {
  it('detects real image types from bytes, not names', () => {
    expect(detectImageType(JPEG)).toBe('image/jpeg');
    expect(detectImageType(PNG)).toBe('image/png');
    expect(detectImageType(WEBP)).toBe('image/webp');
    expect(detectImageType(SVG)).toBeNull(); // SVG can carry scripts: rejected
  });
  it('rejects oversized, empty and unsupported files with useful messages', () => {
    const big = new Uint8Array(5 * 1024 * 1024 + 1);
    big.set(JPEG);
    expect(validateAvatarBytes(big)).toEqual({ error: expect.stringMatching(/5 MB/) });
    expect(validateAvatarBytes(new Uint8Array())).toEqual({ error: expect.stringMatching(/empty/) });
    expect(validateAvatarBytes(SVG)).toEqual({ error: expect.stringMatching(/JPEG, PNG or WebP/) });
    expect(validateAvatarBytes(PNG)).toEqual({ type: 'image/png' });
  });
  it('generates owner-scoped, versioned paths the database accepts', () => {
    const sql = readFileSync(join(__dirname, '../../../supabase/migrations/20261029000001_profile_photos.sql'), 'utf8');
    const pattern = /avatar_path ~ '([^']+)'/.exec(sql)![1];
    const a = newAvatarPath(UID, 'image/jpeg');
    const b = newAvatarPath(UID, 'image/jpeg');
    expect(a).not.toBe(b);
    expect(a.startsWith(`${UID}/`)).toBe(true);
    expect(new RegExp(pattern).test(a)).toBe(true);
    expect(new RegExp(pattern).test(newAvatarPath(UID, 'image/webp'))).toBe(true);
  });
  it('only treats files in the user’s own folder as deletable', () => {
    expect(isOwnAvatarPath(`${UID}/abc.jpg`, UID)).toBe(true);
    expect(isOwnAvatarPath('someone-else/abc.jpg', UID)).toBe(false);
    expect(isOwnAvatarPath(`${UID}/../x.jpg`, UID)).toBe(false);
    expect(isOwnAvatarPath(null, UID)).toBe(false);
  });
});

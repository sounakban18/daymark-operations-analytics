import * as SecureStore from 'expo-secure-store';

// Native session storage backed by the iOS Keychain / Android Keystore.
// SecureStore values are limited to ~2 KB and a Supabase session is larger,
// so values are split into chunks: `<key>.n` holds the count, `<key>.<i>` the parts.
// Web does not use this: supabase-js keeps the session in localStorage there.

const CHUNK = 1800;

async function removeItem(key: string): Promise<void> {
  const n = Number(await SecureStore.getItemAsync(`${key}.n`)) || 0;
  await SecureStore.deleteItemAsync(`${key}.n`);
  await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.deleteItemAsync(`${key}.${i}`)));
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const n = Number(await SecureStore.getItemAsync(`${key}.n`)) || 0;
    if (!n) return null;
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(`${key}.${i}`)));
    // A missing chunk means a torn write; treat as signed out rather than corrupt.
    return parts.some((p) => p === null) ? null : parts.join('');
  },
  async setItem(key: string, value: string): Promise<void> {
    await removeItem(key);
    const parts = value.match(/[\s\S]{1,1800}/g) ?? [''];
    await Promise.all(parts.map((p, i) => SecureStore.setItemAsync(`${key}.${i}`, p)));
    // Count written last: readers never see a partial set as complete.
    await SecureStore.setItemAsync(`${key}.n`, String(parts.length));
  },
  removeItem,
};

export const SECURE_CHUNK_SIZE = CHUNK;

import * as SecureStore from 'expo-secure-store';

import { validateClientConfig } from '../config';
import { secureStorage } from '../secureStorage';

const jwt = (payload: object) => `x.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;
const URL_OK = 'https://abcd.supabase.co';

describe('client config guard', () => {
  it('requires both values', () => {
    expect(validateClientConfig(undefined, 'k')).toHaveProperty('error');
    expect(validateClientConfig(URL_OK, '')).toHaveProperty('error');
  });
  it('accepts publishable and legacy anon keys', () => {
    expect(validateClientConfig(URL_OK, 'sb_publishable_abc')).toEqual({ url: URL_OK, key: 'sb_publishable_abc' });
    expect(validateClientConfig(`${URL_OK}/`, jwt({ role: 'anon' }))).toEqual({ url: URL_OK, key: jwt({ role: 'anon' }) });
  });
  it('refuses server-only secrets in the client bundle', () => {
    expect((validateClientConfig(URL_OK, 'sb_secret_abc') as { error: string }).error).toMatch(/SECRET/);
    expect((validateClientConfig(URL_OK, jwt({ role: 'service_role' })) as { error: string }).error).toMatch(/SECRET/);
  });
  it('rejects non-https URLs and unknown keys', () => {
    expect(validateClientConfig('http://abcd.supabase.co', 'sb_publishable_x')).toHaveProperty('error');
    expect(validateClientConfig('postgresql://postgres:pw@db.abcd.supabase.co:5432/postgres', 'sb_publishable_x')).toHaveProperty('error');
    expect(validateClientConfig(URL_OK, 'random')).toHaveProperty('error');
  });
});

jest.mock('expo-secure-store', () => {
  const store = new Map<string, string>();
  return {
    __store: store,
    getItemAsync: jest.fn(async (k: string) => store.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => {
      if (v.length > 2048) throw new Error('too big for SecureStore');
      store.set(k, v);
    }),
    deleteItemAsync: jest.fn(async (k: string) => void store.delete(k)),
  };
});

describe('secure session storage (native)', () => {
  const store = (SecureStore as unknown as { __store: Map<string, string> }).__store;
  beforeEach(() => store.clear());

  it('round-trips a session larger than one SecureStore value', async () => {
    const big = 'x'.repeat(5000);
    await secureStorage.setItem('sb-auth', big);
    expect(store.get('sb-auth.n')).toBe('3');
    expect(await secureStorage.getItem('sb-auth')).toBe(big);
  });
  it('shrinking a value leaves no stale chunks', async () => {
    await secureStorage.setItem('sb-auth', 'y'.repeat(5000));
    await secureStorage.setItem('sb-auth', 'short');
    expect([...store.keys()].sort()).toEqual(['sb-auth.0', 'sb-auth.n']);
    expect(await secureStorage.getItem('sb-auth')).toBe('short');
  });
  it('remove clears everything; a torn write reads as signed out', async () => {
    await secureStorage.setItem('sb-auth', 'z'.repeat(4000));
    store.delete('sb-auth.1');
    expect(await secureStorage.getItem('sb-auth')).toBeNull();
    await secureStorage.removeItem('sb-auth');
    expect(store.size).toBe(0);
  });
});

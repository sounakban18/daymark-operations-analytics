import { webcrypto } from 'node:crypto';

import { encryptPayload, newSigningKeys, sendWebPush, vapidAuthorization } from '../../../supabase/functions/send-push/webpush';

// The sender runs on Supabase's runtime, which has the same Web Crypto as Node.
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

const fromB64 = (s: string) => new Uint8Array(Buffer.from(s, 'base64url'));
const toB64 = (b: ArrayBuffer | Uint8Array) => Buffer.from(b as ArrayBuffer).toString('base64url');

// RFC 8291, Appendix A.
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  message:
    'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};
const browser = { p256dh: RFC.uaPublic, auth: RFC.auth };

/** What a browser does with a message, written from the RFC rather than from the sender. */
async function decrypt(message: Uint8Array): Promise<string> {
  const salt = message.slice(0, 16);
  const idLength = message[20];
  const senderPublic = message.slice(21, 21 + idLength);
  const ciphertext = message.slice(21 + idLength);
  const subtle = webcrypto.subtle;
  const ua = fromB64(RFC.uaPublic);
  const jwk = { kty: 'EC', crv: 'P-256', d: RFC.uaPrivate, x: toB64(ua.slice(1, 33)), y: toB64(ua.slice(33, 65)) };
  const priv = await subtle.importKey('jwk', jwk, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']);
  const pub = await subtle.importKey('raw', senderPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const shared = await subtle.deriveBits({ name: 'ECDH', public: pub }, priv, 256);
  const hkdf = async (ikm: ArrayBuffer, s: Uint8Array, info: Uint8Array, bytes: number) =>
    subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(s), info: new Uint8Array(info) },
      await subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      bytes * 8,
    );
  const keyInfo = Buffer.concat([Buffer.from('WebPush: info\0'), ua, senderPublic]);
  const ikm = await hkdf(shared, fromB64(RFC.auth), keyInfo, 32);
  const cek = await hkdf(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12);
  const key = await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']);
  const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, ciphertext));
  expect(plain[plain.length - 1]).toBe(2); // the "last record" marker
  return Buffer.from(plain.slice(0, -1)).toString();
}

const vapid = async () => {
  const pair = await webcrypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = await webcrypto.subtle.exportKey('raw', pair.publicKey);
  const jwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
  return { pair, keys: { publicKey: toB64(raw), privateKey: jwk.d as string, subject: 'mailto:owner@example.test' } };
};

describe('encryptPayload', () => {
  it('produces exactly the worked example in RFC 8291', async () => {
    const message = await encryptPayload(RFC.plaintext, browser, {
      salt: fromB64(RFC.salt),
      senderPrivate: RFC.asPrivate,
      senderPublic: RFC.asPublic,
    });
    expect(toB64(message)).toBe(RFC.message);
  });

  it('can be read by the browser it was written for', async () => {
    expect(await decrypt(await encryptPayload('{"body":"hello"}', browser))).toBe('{"body":"hello"}');
  });

  it('uses a new key and salt for every message', async () => {
    const [a, b] = await Promise.all([encryptPayload('same', browser), encryptPayload('same', browser)]);
    expect(toB64(a.slice(0, 16))).not.toBe(toB64(b.slice(0, 16)));
    expect(toB64(a.slice(21, 86))).not.toBe(toB64(b.slice(21, 86)));
  });

  it('refuses a browser key that is not on the curve', async () => {
    await expect(encryptPayload('x', { p256dh: 'A'.repeat(87), auth: RFC.auth })).rejects.toBeDefined();
  });
});

describe('vapidAuthorization', () => {
  it('signs a token for just that push service, for less than a day', async () => {
    const { pair, keys } = await vapid();
    const now = 1_800_000_000;
    const header = await vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc?x=1', keys, now);
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header) as RegExpExecArray;
    expect(k).toBe(keys.publicKey);
    const [head, claims, signature] = jwt.split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    const c = JSON.parse(Buffer.from(claims, 'base64url').toString());
    expect(c.aud).toBe('https://fcm.googleapis.com');
    expect(c.sub).toBe('mailto:owner@example.test');
    expect(c.exp).toBeGreaterThan(now);
    expect(c.exp).toBeLessThanOrEqual(now + 24 * 3600);
    const valid = await webcrypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pair.publicKey,
      fromB64(signature),
      Buffer.from(`${head}.${claims}`),
    );
    expect(valid).toBe(true);
  });
});

describe('sendWebPush', () => {
  it('can sign a request with the automatically provisioned key pair', async () => {
    const keys = await newSigningKeys();
    expect(keys.publicKey).toMatch(/^B[\w-]{86}$/);
    const header = await vapidAuthorization('https://fcm.googleapis.com/send/test', { ...keys, subject: 'https://example.test' });
    expect(header).toContain('k=' + keys.publicKey);
    expect(header).not.toContain(keys.privateKey);
  });

  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  it('posts an encrypted body that expires in a day and reports the status', async () => {
    const { keys } = await vapid();
    const fetchMock = jest.fn(async () => new Response(null, { status: 410 }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const status = await sendWebPush('https://fcm.googleapis.com/fcm/send/abc', browser, '{"body":"private"}', keys);
    expect(status).toBe(410);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://fcm.googleapis.com/fcm/send/abc');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Content-Encoding']).toBe('aes128gcm');
    expect(headers.TTL).toBe('86400');
    expect(headers.Urgency).toBe('high');
    expect(headers.Authorization).toMatch(/^vapid t=/);
    const body = init.body as Uint8Array;
    expect(Buffer.from(body).toString()).not.toContain('private');
    expect(await decrypt(body)).toBe('{"body":"private"}');
  });
});

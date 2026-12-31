// Web Push with Web Crypto only: message encryption (RFC 8291) and the sender's
// signature (VAPID, RFC 8292). No Deno APIs here, so src/lib/__tests__/webpush.test.ts
// can check it against the RFC's worked example.

export type BrowserKeys = { p256dh: string; auth: string };
export type VapidKeys = { publicKey: string; privateKey: string; subject: string };

const encoder = new TextEncoder();

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function toB64(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** A first, authenticated database wake may provision the signing pair in Vault. */
export async function newSigningKeys(): Promise<Pick<VapidKeys, 'publicKey' | 'privateKey'>> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const raw = await crypto.subtle.exportKey('raw', pair.publicKey);
  const { d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  if (!d) throw new Error('Cannot export signing key');
  return { publicKey: toB64(new Uint8Array(raw)), privateKey: d };
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** P-256 private key as a JWK, from its raw public point and private value. */
const privateJwk = (publicKey: Uint8Array, d: string): JsonWebKey => ({
  kty: 'EC',
  crv: 'P-256',
  d,
  x: toB64(publicKey.slice(1, 33)),
  y: toB64(publicKey.slice(33, 65)),
});

async function hkdf(secret: BufferSource, salt: BufferSource, info: BufferSource, bytes: number): Promise<ArrayBuffer> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8);
}

/**
 * The encrypted request body. Only the browser can read it, so the push service sees
 * nothing. `fixed` exists for the RFC's worked example; real sends get a new key and
 * salt every time.
 */
export async function encryptPayload(
  payload: string,
  browser: BrowserKeys,
  fixed?: { salt: Uint8Array<ArrayBuffer>; senderPrivate: string; senderPublic: string },
): Promise<Uint8Array<ArrayBuffer>> {
  const ecdh = { name: 'ECDH', namedCurve: 'P-256' };
  const browserPublic = fromB64(browser.p256dh);
  const browserKey = await crypto.subtle.importKey('raw', browserPublic, ecdh, false, []);

  let senderPrivate: CryptoKey;
  let senderPublic: Uint8Array<ArrayBuffer>;
  if (fixed) {
    senderPublic = fromB64(fixed.senderPublic);
    senderPrivate = await crypto.subtle.importKey('jwk', privateJwk(senderPublic, fixed.senderPrivate), ecdh, false, ['deriveBits']);
  } else {
    const pair = (await crypto.subtle.generateKey(ecdh, true, ['deriveBits'])) as CryptoKeyPair;
    senderPrivate = pair.privateKey;
    senderPublic = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  }
  const salt = fixed?.salt ?? crypto.getRandomValues(new Uint8Array(16));

  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: browserKey }, senderPrivate, 256);
  const keyInfo = join(encoder.encode('WebPush: info\0'), browserPublic, senderPublic);
  const ikm = await hkdf(shared, fromB64(browser.auth), keyInfo, 32);
  const contentKey = await hkdf(ikm, salt, encoder.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(ikm, salt, encoder.encode('Content-Encoding: nonce\0'), 12);

  const key = await crypto.subtle.importKey('raw', contentKey, 'AES-GCM', false, ['encrypt']);
  const plain = join(encoder.encode(payload), new Uint8Array([2])); // 2: this is the last record
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain));

  const recordSize = new Uint8Array([0, 0, 16, 0]); // 4096
  return join(salt, recordSize, new Uint8Array([senderPublic.length]), senderPublic, ciphertext);
}

/** Proves to the push service that the message comes from the holder of the app's key. */
export async function vapidAuthorization(endpoint: string, vapid: VapidKeys, now = Math.floor(Date.now() / 1000)): Promise<string> {
  const part = (o: unknown) => toB64(encoder.encode(JSON.stringify(o)));
  const unsigned = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({
    aud: new URL(endpoint).origin,
    exp: now + 12 * 3600,
    sub: vapid.subject,
  })}`;
  const key = await crypto.subtle.importKey(
    'jwk',
    privateJwk(fromB64(vapid.publicKey), vapid.privateKey),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, encoder.encode(unsigned));
  return `vapid t=${unsigned}.${toB64(new Uint8Array(signature))}, k=${vapid.publicKey}`;
}

/** Sends one message and returns the push service's HTTP status. */
export async function sendWebPush(endpoint: string, browser: BrowserKeys, payload: string, vapid: VapidKeys): Promise<number> {
  const res = await fetch(endpoint, {
    method: 'POST',
    redirect: 'error',
    headers: {
      Authorization: await vapidAuthorization(endpoint, vapid),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: '86400', // a device off for longer than a day doesn't get a stale burst
      Urgency: 'high',
    },
    body: await encryptPayload(payload, browser),
  });
  await res.body?.cancel();
  return res.status;
}

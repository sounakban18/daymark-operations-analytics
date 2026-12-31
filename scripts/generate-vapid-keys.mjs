// Server-side developer tool. Never bundled into the app.
// Creates the key pair that signs web push messages. Run once, see docs/SETUP.md:
//   npm run push:keys -- you@yourcompany.com
// The private key goes only to .env.push (gitignored) and never to the screen, ready for
// `npx supabase secrets set --env-file .env.push`. Delete the file afterwards.
// Push services may use the address to contact you if something goes wrong.
import { Buffer } from 'node:buffer';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';

const FILE = '.env.push';
const email = process.argv[2];
if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email ?? '')) {
  console.error('Usage: npm run push:keys -- you@yourcompany.com');
  process.exit(1);
}
if (existsSync(FILE)) {
  console.error(
    `${FILE} already exists. Delete it first, but only if you mean to replace the keys: everyone would need to turn push on again.`,
  );
  process.exit(1);
}

const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const pub = publicKey.export({ format: 'jwk' });
const raw = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, 'base64url'), Buffer.from(pub.y, 'base64url')]).toString('base64url');
const lines = [`VAPID_PUBLIC_KEY=${raw}`, `VAPID_PRIVATE_KEY=${privateKey.export({ format: 'jwk' }).d}`, `VAPID_SUBJECT=mailto:${email}`];
writeFileSync(FILE, lines.join('\n') + '\n', { mode: 0o600 });

console.log(`Wrote ${FILE}. Public key, safe to share:\n\n  EXPO_PUBLIC_VAPID_PUBLIC_KEY=${raw}\n\nNext steps are in docs/SETUP.md.`);

import { webcrypto } from 'crypto';
import { TextDecoder, TextEncoder } from 'util';

import { strToU8, zipSync, type Zippable } from 'fflate';

import { LIMITS, openBackup, sha256Hex, type Manifest } from '../archive';

Object.assign(globalThis, { TextEncoder, TextDecoder });
if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, 'crypto', { value: webcrypto });

const CHAT = '11111111-1111-1111-1111-111111111111';
const FILE_DIR = `${CHAT}/22222222-2222-2222-2222-222222222222`;
const FILE = `${FILE_DIR}/plan.pdf`;

async function build(change?: { manifest?: (m: Manifest) => void; files?: (f: Zippable) => void }) {
  const chatJson = JSON.stringify({ chat: { id: CHAT }, messages: [{ id: 'm1' }, { id: 'm2' }] });
  const pdf = strToU8('%PDF-1.4 hello');
  const manifest: Manifest = {
    format: 'daymark-chat-backup',
    version: 1,
    backup_id: 'b',
    organization_id: 'o',
    exported_at: '2026-10-31T00:00:00Z',
    complete: true,
    counts: { chats: 1, messages: 2, attachments: 1 },
    chats: [{ id: CHAT, file: `chats/${CHAT}.json`, sha256: await sha256Hex(chatJson), bytes: chatJson.length, messages: 2 }],
    attachments: [{ path: `attachments/${FILE}`, storage_path: FILE, sha256: await sha256Hex(pdf), size: pdf.length }],
    missing_attachments: [],
  };
  change?.manifest?.(manifest);
  const files: Zippable = {
    'manifest.json': strToU8(JSON.stringify(manifest)),
    'manifest.sig': strToU8('abc'),
    'README.txt': strToU8('hello'),
    [`chats/${CHAT}.json`]: strToU8(chatJson),
    [`attachments/${FILE}`]: [pdf, { level: 0 }],
  };
  change?.files?.(files);
  return zipSync(files);
}

describe('opening a backup', () => {
  it('accepts a good backup and returns its parts', async () => {
    const b = await openBackup(await build());
    expect(b.signature).toBe('abc');
    expect(b.chats[0].id).toBe(CHAT);
    expect(b.manifest.counts.messages).toBe(2);
    expect(new TextDecoder().decode(await b.readAttachment(FILE))).toContain('%PDF');
  });

  it('refuses anything that is not a ZIP', async () => {
    await expect(openBackup(strToU8('just some text'))).rejects.toThrow(/isn't a Daymark chat backup/);
  });
  it('refuses a ZIP that is not a backup', async () => {
    await expect(openBackup(zipSync({ 'README.txt': strToU8('hi') }))).rejects.toThrow(/isn't a Daymark chat backup/);
  });
  it('refuses a newer format', async () => {
    await expect(openBackup(await build({ manifest: (m) => void (m.version = 2) }))).rejects.toThrow(/version of Daymark/);
  });

  describe('hostile archives', () => {
    it.each([
      ['path traversal', '../../etc/passwd'],
      ['an absolute path', '/etc/passwd'],
      ['traversal inside attachments', `attachments/${FILE_DIR}/../../evil.pdf`],
      ['an unexpected file', 'evil.exe'],
      ['a script among the chats', `chats/${CHAT}.js`],
      ['a bad chat id', 'chats/not-a-uuid.json'],
    ])('refuses %s', async (_label, name) => {
      await expect(openBackup(await build({ files: (f) => void (f[name] = strToU8('x')) }))).rejects.toThrow(/never does|refused/);
    });

    it('refuses a ZIP bomb without inflating it', async () => {
      const bomb = new Uint8Array(LIMITS.ratio * 2000); // zeros: expands more than any real chat
      await expect(openBackup(await build({ files: (f) => void (f['README.txt'] = bomb) }))).rejects.toThrow(/expands too much/);
    });

    it('refuses an attachment over the size limit', async () => {
      const big = crypto.getRandomValues(new Uint8Array(65536));
      const huge = new Uint8Array(LIMITS.attachmentBytes + 1);
      for (let i = 0; i < huge.length; i += big.length) huge.set(big.subarray(0, Math.min(big.length, huge.length - i)), i);
      await expect(openBackup(await build({ files: (f) => void (f[`attachments/${FILE}`] = [huge, { level: 0 }]) }))).rejects.toThrow(
        /larger than Daymark allows/,
      );
    });
  });

  describe('damaged or edited backups', () => {
    it('refuses a chat edited after the backup', async () => {
      const edited = JSON.stringify({ chat: { id: CHAT }, messages: [{ id: 'm1' }, { id: 'FORGED' }] });
      await expect(openBackup(await build({ files: (f) => void (f[`chats/${CHAT}.json`] = strToU8(edited)) }))).rejects.toThrow(/checksum/);
    });
    it('refuses a file edited after the backup', async () => {
      const b = await openBackup(await build({ files: (f) => void (f[`attachments/${FILE}`] = strToU8('%PDF-1.4 changed')) }));
      await expect(b.readAttachment(FILE)).rejects.toThrow(/checksum/);
    });
    it('gives a plain reason when a chat is too corrupt to read', async () => {
      const zip = await build();
      const name = strToU8(`chats/${CHAT}.json`);
      const at = zip.findIndex((_, i) => name.every((b, j) => zip[i + j] === b));
      zip[at + name.length] = 0xff; // an invalid compressed block
      await expect(openBackup(zip)).rejects.toThrow(/damaged/);
    });
    it('refuses a missing chat', async () => {
      await expect(openBackup(await build({ files: (f) => void delete f[`chats/${CHAT}.json`] }))).rejects.toThrow(/a chat is missing/);
    });
    it('refuses a missing file', async () => {
      await expect(openBackup(await build({ files: (f) => void delete f[`attachments/${FILE}`] }))).rejects.toThrow(/a file is missing/);
    });
    it('refuses something the contents list does not mention', async () => {
      const extra = `attachments/${FILE_DIR}/extra.pdf`;
      await expect(openBackup(await build({ files: (f) => void (f[extra] = strToU8('x')) }))).rejects.toThrow(/doesn.t mention/);
    });
    it('refuses counts that do not add up', async () => {
      await expect(openBackup(await build({ manifest: (m) => void (m.counts.messages = 99) }))).rejects.toThrow(/counts/);
      await expect(openBackup(await build({ manifest: (m) => void (m.chats[0].messages = 1) }))).rejects.toThrow(/wrong number/);
    });
  });
});

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { strToU8, zipSync } from 'fflate';

import { db } from '@/lib/supabase';
import { ThemeProvider } from '@/theme/ThemeProvider';

import * as attachments from '../attachments';
import { MAX_ATTACHMENT_BYTES, MAX_IMAGE_PICK_BYTES, savingLabel, uploadAttachment, validateAttachment } from '../attachments';
import { Composer } from '../Composer';
import { encodeImage } from '../encodeImage';
import { contentMatchesType, isAnimated } from '../fileContent';
import { IMAGE_SETTINGS, optimizeImage } from '../imageOptimizer';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: jest.fn(), usePathname: jest.fn(), Link: () => null }));
jest.mock('@/lib/supabase', () => ({ db: jest.fn(), supabase: null, clientEndpoint: null }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../encodeImage', () => ({ encodeImage: jest.fn() }));

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const OLE2 = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const ofSize = (head: number[], size: number) => {
  const b = new Uint8Array(size);
  b.set(head);
  return b;
};
const text = (s: string) => Array.from(strToU8(s));
const jpeg = (size = 200 * 1024) => ofSize([0xff, 0xd8, 0xff, 0xe0], size);
const png = (size = 200 * 1024) => ofSize([...PNG_SIGNATURE, 0, 0, 0, 0, ...text('IDAT')], size);
const webp = (size = 200 * 1024) => ofSize([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8 ')], size);
const gif = (size = 200 * 1024) => ofSize(text('GIF89a'), size);

describe('file content has to match the claimed type', () => {
  it('recognizes each picture type and refuses a mismatch', () => {
    expect(contentMatchesType(jpeg(), 'image/jpeg')).toBe(true);
    expect(contentMatchesType(png(), 'image/png')).toBe(true);
    expect(contentMatchesType(webp(), 'image/webp')).toBe(true);
    expect(contentMatchesType(gif(), 'image/gif')).toBe(true);
    expect(contentMatchesType(png(), 'image/jpeg')).toBe(false);
    expect(contentMatchesType(strToU8('<svg onload="x()"/>'), 'image/png')).toBe(false);
  });

  it('finds the PDF header, including after a little leading junk, and refuses a disguised program', () => {
    expect(contentMatchesType(strToU8('%PDF-1.7 rest'), 'application/pdf')).toBe(true);
    expect(contentMatchesType(strToU8('junk\n%PDF-1.4 rest'), 'application/pdf')).toBe(true);
    expect(contentMatchesType(ofSize(text('MZ'), 2000), 'application/pdf')).toBe(false);
  });

  it('checks that an Office file is a real package of the right kind', () => {
    const docx = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'word/document.xml': strToU8('<w:document/>') });
    const xlsx = zipSync({ '[Content_Types].xml': strToU8('<Types/>'), 'xl/workbook.xml': strToU8('<workbook/>') });
    expect(contentMatchesType(docx, DOCX)).toBe(true);
    expect(contentMatchesType(xlsx, XLSX)).toBe(true);
    expect(contentMatchesType(xlsx, DOCX)).toBe(false);
    expect(contentMatchesType(zipSync({ 'virus.exe': strToU8('MZ') }), DOCX)).toBe(false);
    expect(contentMatchesType(docx.subarray(0, 40), DOCX)).toBe(false); // truncated
  });

  it('still allows password-protected Office files, older formats and RTF saved as .doc', () => {
    expect(contentMatchesType(ofSize(OLE2, 1000), DOCX)).toBe(true);
    expect(contentMatchesType(ofSize(OLE2, 1000), 'application/msword')).toBe(true);
    expect(contentMatchesType(ofSize(OLE2, 1000), 'application/vnd.ms-excel')).toBe(true);
    expect(contentMatchesType(strToU8('{\\rtf1 hello}'), 'application/msword')).toBe(true);
    expect(contentMatchesType(strToU8('<html><script>x</script></html>'), 'application/vnd.ms-excel')).toBe(false);
  });

  it('accepts text in UTF-8 and UTF-16 and refuses binary pretending to be text', () => {
    expect(contentMatchesType(strToU8('a,b\n1,2'), 'text/csv')).toBe(true);
    expect(contentMatchesType(new Uint8Array([0xff, 0xfe, 0x61, 0x00]), 'text/plain')).toBe(true);
    expect(contentMatchesType(new Uint8Array([0x4d, 0x5a, 0x00, 0x01]), 'text/plain')).toBe(false);
  });
});

describe('animated pictures are left alone', () => {
  it('detects animated PNG and WebP, and GIF always counts', () => {
    const apng = ofSize([...PNG_SIGNATURE, 0, 0, 0, 0, ...text('acTL')], 100);
    expect(isAnimated(apng, 'image/png')).toBe(true);
    expect(isAnimated(png(100), 'image/png')).toBe(false);
    const animatedWebp = ofSize([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP'), ...text('VP8X'), 0, 0, 0, 0, 0x02], 100);
    expect(isAnimated(animatedWebp, 'image/webp')).toBe(true);
    expect(isAnimated(webp(100), 'image/webp')).toBe(false);
    expect(isAnimated(gif(100), 'image/gif')).toBe(true);
    expect(isAnimated(jpeg(100), 'image/jpeg')).toBe(false);
  });
});

describe('optimizeImage keeps the original unless the result is clearly better', () => {
  const input = (bytes: Uint8Array, type: string, name: string) => ({ bytes, type, name, uri: 'file:///x' });
  const LIMIT = MAX_ATTACHMENT_BYTES;

  it('uses a JPEG that saves at least 10% and passes the measured settings', async () => {
    const out = jpeg(100 * 1024);
    const encode = jest.fn().mockResolvedValue(out);
    const r = await optimizeImage(input(jpeg(), 'image/jpeg', 'a.jpg'), LIMIT, encode);
    expect(r).toEqual({ bytes: out, type: 'image/jpeg', name: 'a.jpg' });
    expect(encode.mock.calls[0][1]).toEqual({ type: 'image/jpeg', quality: IMAGE_SETTINGS.jpegQuality, maxEdge: IMAGE_SETTINGS.maxEdge });
  });

  it('turns PNG into WebP, renaming the file', async () => {
    const encode = jest.fn().mockResolvedValue(webp(50 * 1024));
    const r = await optimizeImage(input(png(), 'image/png', 'my.logo.png'), LIMIT, encode);
    expect(r.type).toBe('image/webp');
    expect(r.name).toBe('my.logo.webp');
  });

  it('keeps the original when the saving is too small or the file grew (so re-uploads are not recompressed)', async () => {
    const original = jpeg();
    for (const size of [195 * 1024, 200 * 1024, 300 * 1024]) {
      const r = await optimizeImage(input(original, 'image/jpeg', 'a.jpg'), LIMIT, jest.fn().mockResolvedValue(jpeg(size)));
      expect(r.bytes).toBe(original);
    }
  });

  it('keeps the original when the browser hands back another format (Safari can’t write WebP)', async () => {
    const original = png();
    const r = await optimizeImage(input(original, 'image/png', 'a.png'), LIMIT, jest.fn().mockResolvedValue(png(10 * 1024)));
    expect(r).toEqual({ bytes: original, type: 'image/png', name: 'a.png' });
  });

  it('keeps the original when decoding fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const original = jpeg();
    const r = await optimizeImage(input(original, 'image/jpeg', 'a.jpg'), LIMIT, jest.fn().mockRejectedValue(new Error('decode')));
    expect(r.bytes).toBe(original);
    warn.mockRestore();
  });

  it('never touches small, animated or GIF pictures', async () => {
    const encode = jest.fn();
    await optimizeImage(input(jpeg(50 * 1024), 'image/jpeg', 'small.jpg'), LIMIT, encode);
    await optimizeImage(input(gif(), 'image/gif', 'a.gif'), LIMIT, encode);
    const apng = ofSize([...PNG_SIGNATURE, 0, 0, 0, 0, ...text('acTL')], 200 * 1024);
    await optimizeImage(input(apng, 'image/png', 'a.png'), LIMIT, encode);
    expect(encode).not.toHaveBeenCalled();
  });

  it('takes any real reduction when the original is over the storage limit', async () => {
    const out = jpeg(LIMIT - 10);
    const r = await optimizeImage(input(jpeg(LIMIT + 10), 'image/jpeg', 'big.jpg'), LIMIT, jest.fn().mockResolvedValue(out));
    expect(r.bytes).toBe(out);
  });
});

describe('uploadAttachment', () => {
  const upload = jest.fn();
  const picked = (bytes: Uint8Array, name: string, type: string) => ({
    name,
    type,
    size: bytes.byteLength,
    uri: 'file:///x',
    file: { arrayBuffer: async () => bytes.buffer } as unknown as File,
  });

  beforeEach(() => {
    jest.clearAllMocks();
    upload.mockResolvedValue({ error: null });
    (db as jest.Mock).mockReturnValue({ storage: { from: () => ({ upload }) } });
  });

  it('refuses a disguised file before anything is uploaded', async () => {
    await expect(uploadAttachment('g1', picked(ofSize(text('MZ'), 2000), 'invoice.pdf', 'application/pdf'))).rejects.toThrow(
      /doesn’t match/,
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it('stores documents byte for byte, without running the optimizer', async () => {
    const pdf = strToU8('%PDF-1.7 some content');
    const a = await uploadAttachment('g1', picked(pdf, 'a.pdf', 'application/pdf'));
    expect(encodeImage).not.toHaveBeenCalled();
    expect(Array.from(upload.mock.calls[0][1])).toEqual(Array.from(pdf));
    expect(upload.mock.calls[0][2]).toMatchObject({ contentType: 'application/pdf', upsert: false });
    expect(a).toMatchObject({ name: 'a.pdf', type: 'application/pdf', size: pdf.byteLength, originalSize: pdf.byteLength });
  });

  it('stores the optimized picture, records the original size and reports each stage', async () => {
    const out = jpeg(80 * 1024);
    (encodeImage as jest.Mock).mockResolvedValue(out);
    const stages: string[] = [];
    const a = await uploadAttachment('g1', picked(jpeg(), 'Team photo.jpg', 'image/jpeg'), (s) => stages.push(s));
    expect(stages).toEqual(['Optimizing…', 'Uploading…']);
    expect(upload.mock.calls[0][0]).toMatch(/^g1\/[^/]+\/Team_photo\.jpg$/);
    expect(upload.mock.calls[0][1]).toBe(out);
    expect(upload.mock.calls[0][2].metadata).toEqual({ original_size: 200 * 1024, original_type: 'image/jpeg' });
    expect(a).toMatchObject({ size: out.byteLength, originalSize: 200 * 1024 });
    expect(savingLabel(a)).toBe('saved 60%');
  });

  it('treats a picture with the wrong extension as what it really is', async () => {
    const out = webp(50 * 1024);
    (encodeImage as jest.Mock).mockResolvedValue(out);
    const a = await uploadAttachment('g1', picked(png(), 'actually-a-png.jpg', 'image/jpeg'));
    expect(a).toMatchObject({ type: 'image/webp', name: 'actually-a-png.webp' });
  });

  it('accepts an image up to 25 MB only if it ends up within the 10 MB storage limit', async () => {
    expect(validateAttachment({ name: 'a.jpg', size: MAX_IMAGE_PICK_BYTES, mimeType: 'image/jpeg' })).toBeNull();
    expect(validateAttachment({ name: 'a.jpg', size: MAX_IMAGE_PICK_BYTES + 1, mimeType: 'image/jpeg' })).toMatch(/up to 25 MB/);
    expect(validateAttachment({ name: 'a.gif', size: MAX_ATTACHMENT_BYTES + 1, mimeType: 'image/gif' })).toMatch(/up to 10 MB/);
    (encodeImage as jest.Mock).mockResolvedValue(jpeg(MAX_ATTACHMENT_BYTES + 1));
    await expect(uploadAttachment('g1', picked(jpeg(MAX_ATTACHMENT_BYTES + 1000), 'big.jpg', 'image/jpeg'))).rejects.toThrow(
      /after optimizing/,
    );
    expect(upload).not.toHaveBeenCalled();
  });

  it('shows no saving when nothing changed', () => {
    expect(savingLabel({ size: 100, originalSize: 100 })).toBe('');
    expect(savingLabel({ size: 100 })).toBe('');
  });
});

describe('Composer removes files that were never sent', () => {
  const file = { path: 'g1/u1/a.pdf', name: 'a.pdf', type: 'application/pdf', size: 10, originalSize: 10 };
  const pick = jest.spyOn(attachments, 'pickAttachment');
  const up = jest.spyOn(attachments, 'uploadAttachment');
  const discard = jest.spyOn(attachments, 'discardUpload');
  const open = () =>
    render(
      <ThemeProvider>
        <Composer members={[]} replyTo={null} onCancelReply={jest.fn()} onSend={jest.fn()} groupName="Team" groupId="g1" />
      </ThemeProvider>,
    );

  beforeEach(() => {
    jest.clearAllMocks();
    pick.mockResolvedValue({ name: 'a.pdf', size: 10, type: 'application/pdf', uri: 'x' });
    up.mockResolvedValue(file);
    discard.mockResolvedValue(undefined);
  });

  it('on leaving the chat with a file still waiting', async () => {
    const view = await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Attach a file' }));
    await screen.findByRole('button', { name: 'Remove a.pdf' });
    await view.unmount();
    expect(discard).toHaveBeenCalledWith('g1/u1/a.pdf');
  });

  it('but not after it was sent', async () => {
    const view = await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Attach a file' }));
    await screen.findByRole('button', { name: 'Remove a.pdf' });
    await fireEvent.press(screen.getByRole('button', { name: 'Send message' }));
    await view.unmount();
    expect(discard).not.toHaveBeenCalled();
  });

  it('when the upload finishes after they already left', async () => {
    let finish: (a: typeof file) => void = () => undefined;
    up.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const view = await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Attach a file' }));
    await waitFor(() => expect(up).toHaveBeenCalled());
    await view.unmount();
    await act(async () => finish(file));
    expect(discard).toHaveBeenCalledWith('g1/u1/a.pdf');
  });
});

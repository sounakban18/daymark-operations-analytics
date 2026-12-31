import { isOrgAdmin } from '@/features/admin/members';
import { countByStatus, presenceLabel } from '@/features/presence/presence';

import { MAX_ATTACHMENT_BYTES, resolveType, safeFileName, validateAttachment } from '../attachments';
import { EMOJIS } from '../EmojiPicker';
import { exportFileName, formatTranscript } from '../export';

jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }));
jest.mock('expo-router', () => ({ useRouter: jest.fn(), usePathname: jest.fn(), Link: () => null }));
jest.mock('@/lib/supabase', () => ({ db: jest.fn(), clientEndpoint: null }));

describe('attachments: what may be sent (the bucket enforces the same list and limit)', () => {
  it('accepts PDFs, images and office files, by type or by extension', () => {
    expect(resolveType('a.pdf', 'application/pdf')).toBe('application/pdf');
    expect(resolveType('Photo.JPG', '')).toBe('image/jpeg');
    expect(resolveType('sheet.xlsx', 'application/octet-stream')).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    expect(validateAttachment({ name: 'scan.png', size: 2000, mimeType: 'image/png' })).toBeNull();
  });
  it('rejects risky or unknown types (no SVG/HTML/executables)', () => {
    for (const name of ['x.svg', 'x.html', 'x.exe', 'x.js', 'noext'])
      expect(validateAttachment({ name, size: 10 })).toMatch(/can’t be sent/);
  });
  it('rejects empty and oversize files with a plain reason', () => {
    expect(validateAttachment({ name: 'a.pdf', size: 0 })).toMatch(/empty/);
    expect(validateAttachment({ name: 'a.pdf', size: MAX_ATTACHMENT_BYTES + 1 })).toMatch(/up to 10 MB/);
  });
  it('makes storage-safe names that keep the extension', () => {
    expect(safeFileName('Q3 plan (v2).pdf', 'application/pdf')).toBe('Q3_plan_v2.pdf');
    expect(safeFileName('../../etc/passwd', 'text/plain')).toMatch(/^[A-Za-z0-9._-]+$/);
    expect(safeFileName('???.png', 'image/png')).toBe('file.png');
  });
});

describe('chat export transcript', () => {
  it('lists messages oldest first with author, time and file names', () => {
    const t = formatTranscript(
      [
        { created_at: '2026-10-28T09:05:00', author: 'Grace', body: 'Ready?', attachment_name: null },
        { created_at: '2026-10-28T09:06:00', author: 'Arun', body: '', attachment_name: 'plan.pdf' },
      ],
      'Production',
      new Date('2026-10-28T10:00:00'),
    );
    expect(t).toContain('Chat: Production');
    expect(t).toContain('Messages: 2');
    expect(t).toContain('[2026-10-28 09:05] Grace: Ready?');
    expect(t).toContain('[2026-10-28 09:06] Arun: (file: plan.pdf)');
  });
  it('uses a safe file name', () =>
    expect(exportFileName('Floor / Line 2', new Date('2026-10-28T00:00:00Z'))).toBe('Floor-Line-2-2026-10-28.txt'));
});

describe('emoji picker', () => {
  it('has a non-empty set per category with no blanks', () => {
    for (const list of Object.values(EMOJIS)) {
      expect(list.length).toBeGreaterThan(10);
      expect(list.every((e) => e.trim().length > 0)).toBe(true);
    }
  });
});

describe('isOrgAdmin mirrors public.is_org_admin()', () => {
  it('only active administrators and the active workspace owner', () => {
    expect(isOrgAdmin({ isPlatformOwner: false, membership: { role: 'super_admin', status: 'active' } })).toBe(true);
    expect(isOrgAdmin({ isPlatformOwner: true, membership: { role: 'member', status: 'active' } })).toBe(true);
    expect(isOrgAdmin({ isPlatformOwner: false, membership: { role: 'manager', status: 'active' } })).toBe(false);
    expect(isOrgAdmin({ isPlatformOwner: true, membership: { role: 'super_admin', status: 'deactivated' } })).toBe(false);
    expect(isOrgAdmin({ isPlatformOwner: false, membership: null })).toBe(false);
  });
});

describe('presence labels', () => {
  const now = new Date('2026-10-28T10:00:00Z');
  it('describes each state plainly', () => {
    expect(presenceLabel({ status: 'online', last_seen_at: now.toISOString(), client: 'web' }, now)).toBe('Online now · web');
    expect(presenceLabel({ status: 'away', last_seen_at: now.toISOString(), client: 'ios' }, now)).toBe(
      'Away · iPhone/iPad in the background',
    );
    expect(presenceLabel({ status: 'offline', last_seen_at: '2026-10-28T09:55:00Z', client: 'web' }, now)).toBe(
      'Offline · last seen 5m ago',
    );
    expect(presenceLabel({ status: 'offline', last_seen_at: null, client: null }, now)).toBe('Not seen yet');
  });
  it('counts by status', () => {
    expect(countByStatus([{ status: 'online' }, { status: 'offline' }, { status: 'online' }])).toEqual({ online: 2, away: 0, offline: 1 });
  });
});

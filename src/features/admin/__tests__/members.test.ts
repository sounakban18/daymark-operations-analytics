import type { AdminMember } from '../api';
import { DEFAULT_FILTERS, filterMembers, memberActions, memberStats, NO_DEPARTMENT, type Viewer } from '../members';

const m = (over: Partial<AdminMember>): AdminMember => ({
  user_id: 'x',
  display_name: 'X',
  email: 'x@example.test',
  role: 'member',
  status: 'active',
  job_title: null,
  is_platform_owner: false,
  departments: [],
  created_at: '2026-01-01T00:00:00Z',
  last_sign_in_at: null,
  avatar_path: null,
  ...over,
});

const owner = m({ user_id: 'o', display_name: 'Olivia', role: 'super_admin', is_platform_owner: true, departments: ['Admin'] });
const admin = m({ user_id: 'a', display_name: 'Arun', role: 'super_admin', last_sign_in_at: '2026-10-20T00:00:00Z' });
const mgr = m({ user_id: 'g', display_name: 'Grace', role: 'manager', job_title: 'Plant lead', departments: ['Production'] });
const pend = m({ user_id: 'p', display_name: 'Pia', status: 'pending', created_at: '2026-10-25T00:00:00Z' });
const gone = m({ user_id: 'd', display_name: 'Dev', status: 'deactivated', departments: ['Production'] });
const all = [mgr, gone, owner, pend, admin];

describe('filterMembers', () => {
  it('sorts by name by default', () => {
    expect(filterMembers(all, DEFAULT_FILTERS).map((x) => x.display_name)).toEqual(['Arun', 'Dev', 'Grace', 'Olivia', 'Pia']);
  });
  it('combines view, department and search', () => {
    expect(filterMembers(all, { ...DEFAULT_FILTERS, view: 'super_admin' }).map((x) => x.user_id)).toEqual(['a', 'o']);
    expect(filterMembers(all, { ...DEFAULT_FILTERS, view: 'deactivated' }).map((x) => x.user_id)).toEqual(['d']);
    expect(filterMembers(all, { ...DEFAULT_FILTERS, department: 'Production' }).map((x) => x.user_id)).toEqual(['d', 'g']);
    expect(filterMembers(all, { ...DEFAULT_FILTERS, department: NO_DEPARTMENT }).map((x) => x.user_id)).toEqual(['a', 'p']);
    expect(filterMembers(all, { ...DEFAULT_FILTERS, term: 'plant' }).map((x) => x.user_id)).toEqual(['g']);
    expect(filterMembers(all, { ...DEFAULT_FILTERS, department: 'Production', view: 'manager', term: 'gr' })).toHaveLength(1);
  });
  it('sorts by recency and last sign-in', () => {
    expect(filterMembers(all, { ...DEFAULT_FILTERS, sort: 'recent' })[0].user_id).toBe('p');
    expect(filterMembers(all, { ...DEFAULT_FILTERS, sort: 'last_seen' })[0].user_id).toBe('a');
  });
});

describe('memberStats', () => {
  it('counts statuses and recent additions', () => {
    const s = memberStats(all, Date.parse('2026-10-27T00:00:00Z'));
    expect(s).toMatchObject({ total: 5, active: 3, pending: 1, deactivated: 1, addedLast30Days: 1 });
    expect(s.departments).toEqual(['Admin', 'Production']);
  });
});

describe('memberActions mirrors org_members_guard', () => {
  const superViewer: Viewer = { userId: 'a', role: 'super_admin', isPlatformOwner: false };
  const mgrViewer: Viewer = { userId: 'g', role: 'manager', isPlatformOwner: false };
  const everything = () => true;

  it('nobody changes their own role or status', () => {
    const a = memberActions(superViewer, everything, admin);
    expect([a.self, a.canEditRole, a.canStatus]).toEqual([true, false, false]);
  });
  it('the Platform Owner is locked for everyone else', () => {
    const a = memberActions(superViewer, everything, owner);
    expect([a.locked, a.canEditRole, a.canStatus, a.canGrant]).toEqual([true, false, false, false]);
  });
  it('only super admins act on super admins or grant the role', () => {
    const asMgr = memberActions(mgrViewer, everything, admin);
    expect([asMgr.canEditRole, asMgr.canStatus]).toEqual([false, false]);
    expect(memberActions(mgrViewer, everything, pend).roleOptions).toEqual(['member', 'manager']);
    expect(memberActions(superViewer, everything, pend).roleOptions).toContain('super_admin');
  });
  it('requires the matching permission', () => {
    const onlyDeactivate = (p: string) => p === 'admin.members.deactivate';
    const a = memberActions(mgrViewer, onlyDeactivate, pend);
    expect([a.canEditRole, a.canStatus, a.canGrant]).toEqual([false, true, false]);
  });
});

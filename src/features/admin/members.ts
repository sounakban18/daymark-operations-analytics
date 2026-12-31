import type { OrgRole, Permission } from '@/lib/permissions';

import type { AdminMember } from './api';

// Pure helpers for the Members page: filtering, summary counts, and which
// actions the signed-in user may take on a row. The action rules mirror
// org_members_guard (the database is the real enforcement).

export type MemberView = 'all' | 'super_admin' | 'manager' | 'pending' | 'deactivated';
export type MemberSort = 'name' | 'recent' | 'last_seen';
export const NO_DEPARTMENT = '__none';

export type MemberFilters = { view: MemberView; term: string; department: string; sort: MemberSort };
export const DEFAULT_FILTERS: MemberFilters = { view: 'all', term: '', department: '', sort: 'name' };

export function matchesView(m: AdminMember, view: MemberView) {
  if (view === 'all') return true;
  if (view === 'pending' || view === 'deactivated') return m.status === view;
  return m.role === view;
}

const nameOf = (m: AdminMember) => (m.display_name || m.email).toLowerCase();
const time = (s: string | null) => (s ? Date.parse(s) : 0);

export function filterMembers(list: AdminMember[], f: MemberFilters): AdminMember[] {
  const term = f.term.trim().toLowerCase();
  const out = list.filter(
    (m) =>
      matchesView(m, f.view) &&
      (!f.department || (f.department === NO_DEPARTMENT ? !m.departments.length : m.departments.includes(f.department))) &&
      (!term || [m.display_name, m.email, m.job_title ?? ''].some((v) => v.toLowerCase().includes(term))),
  );
  const by: Record<MemberSort, (a: AdminMember, b: AdminMember) => number> = {
    name: (a, b) => nameOf(a).localeCompare(nameOf(b)),
    recent: (a, b) => time(b.created_at) - time(a.created_at),
    last_seen: (a, b) => time(b.last_sign_in_at) - time(a.last_sign_in_at) || nameOf(a).localeCompare(nameOf(b)),
  };
  return out.sort(by[f.sort]);
}

export function memberStats(list: AdminMember[], now = Date.now()) {
  const count = (s: AdminMember['status']) => list.filter((m) => m.status === s).length;
  return {
    total: list.length,
    active: count('active'),
    pending: count('pending'),
    deactivated: count('deactivated'),
    addedLast30Days: list.filter((m) => now - time(m.created_at) <= 30 * 86_400_000).length,
    departments: [...new Set(list.flatMap((m) => m.departments))].sort(),
  };
}

export type Viewer = { userId: string; role: OrgRole | null | undefined; isPlatformOwner: boolean };

/** What the viewer may do to `target`. UI only — RLS + org_members_guard decide. */
export function memberActions(viewer: Viewer, can: (p: Permission) => boolean, target: AdminMember) {
  const self = target.user_id === viewer.userId;
  const locked = target.is_platform_owner && !viewer.isPlatformOwner;
  const callerIsSuper = viewer.role === 'super_admin';
  // Only super admins may touch a super admin's role or status.
  const superGate = target.role !== 'super_admin' || callerIsSuper;
  const roleOptions: OrgRole[] = callerIsSuper ? ['member', 'manager', 'super_admin'] : ['member', 'manager'];
  return {
    self,
    locked,
    canEditRole: can('admin.members.update') && !self && !locked && superGate,
    canEditTitle: can('admin.members.update') && !locked,
    canStatus: can('admin.members.deactivate') && !self && !locked && superGate,
    canGrant: can('admin.permissions.manage') && !self && !locked,
    roleOptions,
  };
}

/**
 * Workspace owner or administrator, while active. Mirrors public.is_org_admin():
 * only they may create chats, edit chat details, export chat history and see
 * who is online. UI hint only — the database enforces it.
 */
export function isOrgAdmin(a: { isPlatformOwner: boolean; membership?: { role?: string | null; status?: string | null } | null }) {
  return a.membership?.status === 'active' && (a.membership.role === 'super_admin' || a.isPlatformOwner);
}

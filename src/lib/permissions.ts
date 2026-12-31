// Typed permission catalog. This mirrors public.role_permissions() and the
// permission_grants CHECK constraint. It drives UI visibility ONLY; the
// database (RLS + triggers) is the security boundary.

export const PERMISSIONS = [
  'home.read',
  'chat.read',
  'chat.send',
  'chat.manage_groups',
  'chat.manage_members',
  'tasks.read',
  'tasks.create',
  'tasks.update_own',
  'tasks.update_assigned',
  'tasks.assign',
  'tasks.delete',
  'tasks.review',
  'calendar.read',
  'approvals.read',
  'approvals.decide',
  'notifications.read',
  'notifications.manage_preferences',
  'profile.read_own',
  'profile.update_own',
  'admin.members.read',
  'admin.members.invite',
  'admin.members.update',
  'admin.members.deactivate',
  'admin.departments.manage',
  'admin.groups.manage',
  'admin.permissions.manage',
  'admin.audit.read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];
export type OrgRole = 'super_admin' | 'manager' | 'member';

export const BASELINE: readonly Permission[] = [
  'home.read',
  'notifications.read',
  'notifications.manage_preferences',
  'profile.read_own',
  'profile.update_own',
];

export function rolePermissions(role: OrgRole): readonly Permission[] {
  return role === 'super_admin' ? PERMISSIONS : BASELINE;
}

export function isPermission(v: string): v is Permission {
  return (PERMISSIONS as readonly string[]).includes(v);
}

export type Grant = { permission: string; group_id: string | null };

/** 'all' = org-wide; a Set = only inside those groups. */
export type EffectivePermissions = Map<Permission, 'all' | Set<string>>;

export function effectivePermissions(role: OrgRole, grants: Grant[]): EffectivePermissions {
  const out: EffectivePermissions = new Map();
  for (const p of rolePermissions(role)) out.set(p, 'all');
  for (const g of grants) {
    if (!isPermission(g.permission)) continue;
    const cur = out.get(g.permission);
    if (cur === 'all') continue;
    if (g.group_id === null) out.set(g.permission, 'all');
    else out.set(g.permission, new Set([...(cur ?? []), g.group_id]));
  }
  return out;
}

/**
 * Without a group: true if held at any scope (module visibility).
 * With a group: true if held org-wide or for that group.
 * With `orgWide: true`: only an org-wide grant counts (personal-task actions).
 */
export function can(perms: EffectivePermissions, p: Permission, groupId?: string | null, orgWide = false): boolean {
  const v = perms.get(p);
  if (!v) return false;
  if (v === 'all') return true;
  if (orgWide) return false;
  return groupId ? v.has(groupId) : groupId === undefined;
}

export type NavKey = 'home' | 'chats' | 'tasks' | 'calendar' | 'approvals' | 'notifications' | 'admin';

const NAV_REQUIREMENTS: Record<NavKey, Permission[]> = {
  home: ['home.read'],
  chats: ['chat.read'],
  tasks: ['tasks.read'],
  calendar: ['calendar.read', 'tasks.read'],
  approvals: ['approvals.read'],
  notifications: ['notifications.read'],
  admin: [],
};

export const ADMIN_PERMISSIONS: Permission[] = PERMISSIONS.filter((p) => p.startsWith('admin.'));

export function visibleNav(perms: EffectivePermissions): NavKey[] {
  return (Object.keys(NAV_REQUIREMENTS) as NavKey[]).filter((k) =>
    k === 'admin' ? ADMIN_PERMISSIONS.some((p) => can(perms, p)) : NAV_REQUIREMENTS[k].every((p) => can(perms, p)),
  );
}

// Human-friendly grouping for the access editor (raw strings never shown alone).
export const PERMISSION_GROUPS: { title: string; items: { key: Permission; label: string; groupScopable?: boolean }[] }[] = [
  {
    title: 'Chats',
    items: [
      { key: 'chat.read', label: 'Read messages', groupScopable: true },
      { key: 'chat.send', label: 'Send messages', groupScopable: true },
      { key: 'chat.manage_groups', label: 'Archive and restore chats' },
      { key: 'chat.manage_members', label: 'Manage chat members', groupScopable: true },
    ],
  },
  {
    title: 'Tasks',
    items: [
      { key: 'tasks.read', label: 'View tasks', groupScopable: true },
      { key: 'tasks.create', label: 'Create tasks', groupScopable: true },
      { key: 'tasks.update_own', label: 'Edit tasks they created', groupScopable: true },
      { key: 'tasks.update_assigned', label: 'Update status of assigned tasks', groupScopable: true },
      { key: 'tasks.assign', label: 'Assign tasks to others', groupScopable: true },
      { key: 'tasks.delete', label: 'Delete tasks', groupScopable: true },
      { key: 'calendar.read', label: 'Calendar' },
    ],
  },
  {
    title: 'Approvals',
    items: [
      { key: 'approvals.read', label: 'See work waiting for approval' },
      { key: 'approvals.decide', label: 'Approve or request changes', groupScopable: true },
    ],
  },
  {
    title: 'Administration',
    items: [
      { key: 'admin.members.read', label: 'View member directory' },
      { key: 'admin.members.invite', label: 'Invite members' },
      { key: 'admin.members.update', label: 'Edit member roles' },
      { key: 'admin.members.deactivate', label: 'Activate / deactivate members' },
      { key: 'admin.departments.manage', label: 'Manage departments' },
      { key: 'admin.groups.manage', label: 'Manage all chats' },
      { key: 'admin.permissions.manage', label: 'Manage access' },
      { key: 'admin.audit.read', label: 'Read audit log' },
    ],
  },
];

/** A sensible starter set an admin can apply in one tap. */
export const STARTER_MEMBER_ACCESS: Permission[] = [
  'chat.read',
  'chat.send',
  'tasks.read',
  'tasks.create',
  'tasks.update_own',
  'tasks.update_assigned',
  'calendar.read',
];

/**
 * Ready-made access sets for non-technical admins. Built only from existing
 * permission keys; applying one grants the missing keys (server delegation
 * rules still apply). Removal stays per permission under "Customize".
 */
export type PresetKey = 'basic' | 'lead' | 'reviewer';
export const ACCESS_PRESETS: { key: PresetKey; label: string; description: string; perms: Permission[] }[] = [
  { key: 'basic', label: 'Basic member', description: 'Chats, tasks and calendar', perms: STARTER_MEMBER_ACCESS },
  {
    key: 'reviewer',
    label: 'Reviewer',
    description: 'Basic, plus approving work',
    perms: [...STARTER_MEMBER_ACCESS, 'approvals.read', 'approvals.decide'],
  },
  {
    key: 'lead',
    label: 'Team lead',
    description: 'Reviewer, plus giving tasks to others and managing chat members',
    perms: [...STARTER_MEMBER_ACCESS, 'approvals.read', 'approvals.decide', 'tasks.assign', 'chat.manage_members'],
  },
];

/** Access sets only ever add. The message says so, because that's easy to assume otherwise. */
export function presetResultMessage(label: string, added: number): string {
  return added
    ? `Added ${label} access. Nothing was removed.`
    : `They already have everything in ${label}. Nothing was removed; use "Customize" to remove access.`;
}

/** Which preset an org-wide grant set matches exactly; 'custom' otherwise, 'none' when empty. */
export function matchPreset(orgWide: Iterable<string>): PresetKey | 'custom' | 'none' {
  const held = new Set(orgWide);
  if (!held.size) return 'none';
  const exact = ACCESS_PRESETS.find((p) => p.perms.length === held.size && p.perms.every((x) => held.has(x)));
  return exact?.key ?? 'custom';
}

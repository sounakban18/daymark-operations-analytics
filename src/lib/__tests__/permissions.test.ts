import { readFileSync } from 'fs';
import { join } from 'path';

import {
  ACCESS_PRESETS,
  BASELINE,
  can,
  effectivePermissions,
  isPermission,
  matchPreset,
  presetResultMessage,
  PERMISSIONS,
  rolePermissions,
  STARTER_MEMBER_ACCESS,
  visibleNav,
} from '../permissions';

const sql = readFileSync(join(__dirname, '../../../supabase/migrations/20261027000002_security.sql'), 'utf8');
const schema = readFileSync(join(__dirname, '../../../supabase/migrations/20261027000001_schema.sql'), 'utf8');
const quoted = (s: string) => [...s.matchAll(/'([a-z_.]+)'/g)].map((m) => m[1]);

describe('permission catalog stays in sync with the database', () => {
  it('matches the permission_grants CHECK constraint', () => {
    const block = schema.slice(
      schema.indexOf('permission text not null check (permission in ('),
      schema.indexOf('group_id uuid references public.groups'),
    );
    expect(new Set(quoted(block))).toEqual(new Set(PERMISSIONS));
  });

  it('matches role_permissions() for super_admin and the baseline', () => {
    const fn = sql.slice(sql.indexOf('function public.role_permissions'), sql.indexOf('-- Internal: does `uid` hold'));
    const [superPart, basePart] = fn.split('] else array[');
    expect(new Set(quoted(superPart).filter((p) => p.includes('.')))).toEqual(new Set(PERMISSIONS));
    expect(new Set(quoted(basePart))).toEqual(new Set(BASELINE));
  });
});

describe('effective permissions', () => {
  it('members get only the baseline by role (deny by default)', () => {
    const p = effectivePermissions('member', []);
    expect(can(p, 'home.read')).toBe(true);
    expect(can(p, 'chat.read')).toBe(false);
    expect(can(p, 'tasks.read')).toBe(false);
    expect(visibleNav(p)).toEqual(['home', 'notifications']);
  });

  it('manager role alone grants nothing extra', () => {
    expect(rolePermissions('manager')).toEqual(rolePermissions('member'));
  });

  it('super admins get every module, including admin', () => {
    const p = effectivePermissions('super_admin', []);
    expect(visibleNav(p)).toEqual(['home', 'chats', 'tasks', 'calendar', 'approvals', 'notifications', 'admin']);
  });

  it('group-scoped grants apply only inside that group', () => {
    const p = effectivePermissions('member', [{ permission: 'tasks.assign', group_id: 'g1' }]);
    expect(can(p, 'tasks.assign', 'g1')).toBe(true);
    expect(can(p, 'tasks.assign', 'g2')).toBe(false);
    expect(can(p, 'tasks.assign', null)).toBe(false); // personal tasks need org-wide
    expect(can(p, 'tasks.assign')).toBe(true); // module visibility: any scope
    expect(can(p, 'tasks.assign', 'g1', true)).toBe(false); // orgWide required
  });

  it('an org-wide grant beats a scoped one', () => {
    const p = effectivePermissions('member', [
      { permission: 'chat.read', group_id: 'g1' },
      { permission: 'chat.read', group_id: null },
    ]);
    expect(can(p, 'chat.read', 'anything')).toBe(true);
  });

  it('ignores unknown permission strings', () => {
    const p = effectivePermissions('member', [{ permission: 'admin.everything', group_id: null }]);
    expect(visibleNav(p)).not.toContain('admin');
  });

  it('navigation follows grants', () => {
    const p = effectivePermissions('member', [
      { permission: 'chat.read', group_id: null },
      { permission: 'tasks.read', group_id: null },
    ]);
    expect(visibleNav(p)).toEqual(['home', 'chats', 'tasks', 'notifications']);
    const withCal = effectivePermissions('member', [
      { permission: 'calendar.read', group_id: null },
      { permission: 'tasks.read', group_id: null },
      { permission: 'admin.audit.read', group_id: null },
    ]);
    expect(visibleNav(withCal)).toEqual(['home', 'tasks', 'calendar', 'notifications', 'admin']);
  });

  it('calendar needs tasks.read as well', () => {
    const p = effectivePermissions('member', [{ permission: 'calendar.read', group_id: null }]);
    expect(visibleNav(p)).not.toContain('calendar');
  });
});

describe('access presets', () => {
  it('are built only from real permission keys, each a superset of the last', () => {
    const [basic, reviewer, lead] = ['basic', 'reviewer', 'lead'].map((k) => ACCESS_PRESETS.find((p) => p.key === k)!.perms);
    for (const p of [...basic, ...reviewer, ...lead]) expect(isPermission(p)).toBe(true);
    expect(basic.every((p) => reviewer.includes(p))).toBe(true);
    expect(reviewer.every((p) => lead.includes(p))).toBe(true);
  });
  it('matchPreset recognises exact sets and calls everything else custom', () => {
    expect(matchPreset([])).toBe('none');
    expect(matchPreset(STARTER_MEMBER_ACCESS)).toBe('basic');
    expect(matchPreset([...STARTER_MEMBER_ACCESS, 'approvals.read', 'approvals.decide'])).toBe('reviewer');
    expect(matchPreset([...STARTER_MEMBER_ACCESS, 'admin.audit.read'])).toBe('custom');
  });
});

describe('access sets say what they actually did', () => {
  it('never claims a set was applied when nothing changed', () => {
    expect(presetResultMessage('Basic member', 0)).toMatch(/already have everything/);
    expect(presetResultMessage('Basic member', 0)).toMatch(/Nothing was removed/);
    expect(presetResultMessage('Basic member', 0)).not.toMatch(/applied/);
  });
  it('says nothing was removed when it adds', () => {
    expect(presetResultMessage('Team lead', 3)).toBe('Added Team lead access. Nothing was removed.');
  });
});

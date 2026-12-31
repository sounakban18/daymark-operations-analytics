import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError, type QueryData } from '@supabase/supabase-js';

import { authRedirect } from '@/features/auth/AuthCard';
import { unwrap, UserFacingError } from '@/lib/errors';
import type { OrgRole, Permission } from '@/lib/permissions';
import { db, type DB } from '@/lib/supabase';
import type { TablesUpdate } from '@/types/database';

export type AdminMember = {
  user_id: string;
  display_name: string;
  email: string;
  role: OrgRole;
  status: 'pending' | 'active' | 'deactivated';
  job_title: string | null;
  is_platform_owner: boolean;
  departments: string[];
  created_at: string;
  last_sign_in_at: string | null;
  avatar_path: string | null;
};

export const ROLE_LABEL: Record<OrgRole, string> = { super_admin: 'Administrator', manager: 'Manager', member: 'Member' };

export function useMembers() {
  return useQuery({
    queryKey: ['admin', 'members'],
    // SECURITY DEFINER RPC that checks admin.members.read before returning emails.
    queryFn: async () => unwrap(await db().rpc('admin_list_members')) as AdminMember[],
  });
}

function useInvalidateAdmin() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['admin'] });
}

export function useUpdateMember(userId: string) {
  const invalidate = useInvalidateAdmin();
  return useMutation({
    mutationFn: async (patch: Pick<TablesUpdate<'organization_members'>, 'role' | 'status' | 'job_title'>) => {
      const rows = unwrap(await db().from('organization_members').update(patch).eq('user_id', userId).select('user_id'));
      if (!rows.length) throw new Error("You don't have permission to change this member.");
    },
    onSuccess: invalidate,
  });
}

export function useMemberAccess(userId: string) {
  return useQuery({
    queryKey: ['admin', 'access', userId],
    queryFn: async () => {
      const c = db();
      const [grants, groups] = await Promise.all([
        c.from('permission_grants').select('id, permission, group_id, grp:groups(name)').eq('user_id', userId).then(unwrap),
        c.from('group_members').select('group_id, grp:groups(name)').eq('user_id', userId).then(unwrap),
      ]);
      return { grants, groups };
    },
  });
}

export function useGrantMutations(userId: string) {
  const invalidate = useInvalidateAdmin();
  return {
    grant: useMutation({
      mutationFn: async (items: { permission: Permission; group_id: string | null }[]) =>
        // granted_by / organization_id are set server-side; RLS enforces delegation.
        unwrap(
          await db()
            .from('permission_grants')
            .upsert(
              items.map((i) => ({ user_id: userId, ...i })),
              { onConflict: 'organization_id,user_id,permission,group_id', ignoreDuplicates: true },
            ),
        ),
      onSuccess: invalidate,
    }),
    revoke: useMutation({
      mutationFn: async (grantId: string) => {
        const rows = unwrap(await db().from('permission_grants').delete().eq('id', grantId).select('id'));
        if (!rows.length) throw new Error("You can't revoke that permission.");
      },
      onSuccess: invalidate,
    }),
  };
}

export function useInvitations(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'invitations'],
    enabled,
    queryFn: async () =>
      unwrap(
        await db()
          .from('invitations')
          .select('id, email, role, job_title, status, created_at')
          .eq('status', 'pending')
          .order('created_at', { ascending: false }),
      ),
  });
}

export type InviteInput = {
  email: string;
  role: OrgRole;
  job_title: string;
  initial_permissions: Permission[];
  initial_group_ids: string[];
  initial_department_ids: string[];
};

/** Turns an invite-member failure into a message people can act on (details go to the console). */
export async function inviteErrorFrom(error: unknown): Promise<UserFacingError> {
  console.error('[daymark] invite-member failed', error);
  if (error instanceof FunctionsHttpError) {
    const res = error.context as Response;
    const body = (await res
      .clone()
      .json()
      .catch(() => null)) as { error?: string; code?: string; message?: string } | null;
    console.error('[daymark] invite-member response', res.status, body);
    // Our function always answers { error }: a readable reason (permission, duplicate, validation).
    if (body?.error) return new UserFacingError(body.error, { cause: error });
    if (res.status === 404) {
      return new UserFacingError(
        "Invitations aren't set up yet: the invite-member service isn't deployed. An administrator needs to deploy it (docs/SETUP.md, step 7).",
        { cause: error },
      );
    }
    if (res.status === 401)
      return new UserFacingError('Your session has expired. Sign out and sign in again, then retry.', { cause: error });
    return new UserFacingError(`The invitation service returned an error (${res.status}). Try again in a minute.`, { cause: error });
  }
  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    return new UserFacingError(
      "Couldn't reach the invitation service. Check your connection. If you're online, the service may not be deployed yet (docs/SETUP.md, step 7).",
      { cause: error },
    );
  }
  return new UserFacingError("The invitation couldn't be sent. Try again in a minute.", { cause: error });
}

export function useInvite() {
  const invalidate = useInvalidateAdmin();
  return useMutation({
    mutationFn: async (input: InviteInput) => {
      const { data, error } = await db().functions.invoke<{ invitation_id?: string; error?: string }>('invite-member', {
        body: { ...input, redirect_to: authRedirect('/account/accept-invitation') },
      });
      if (error) throw await inviteErrorFrom(error);
      if (!data?.invitation_id) throw await inviteErrorFrom(new Error(`Unexpected response: ${JSON.stringify(data)}`));
      return data;
    },
    onSuccess: invalidate,
  });
}

export function useCancelInvitation() {
  const invalidate = useInvalidateAdmin();
  return useMutation({
    mutationFn: async (id: string) =>
      unwrap(await db().from('invitations').update({ status: 'cancelled' }).eq('id', id).select('id').single()),
    onSuccess: invalidate,
  });
}

// ── departments ──

export function useDepartments() {
  return useQuery({
    queryKey: ['admin', 'departments'],
    queryFn: async () =>
      unwrap(await db().from('departments').select('id, name, description, archived_at, department_members(count)').order('name')),
  });
}

export function useDepartmentMutations() {
  const invalidate = useInvalidateAdmin();
  return {
    save: useMutation({
      mutationFn: async (d: { id?: string; name: string; description: string | null; archived_at?: string | null }) =>
        d.id
          ? unwrap(
              await db()
                .from('departments')
                .update({ name: d.name, description: d.description, archived_at: d.archived_at })
                .eq('id', d.id)
                .select('id')
                .single(),
            )
          : unwrap(await db().from('departments').insert({ name: d.name, description: d.description }).select('id').single()),
      onSuccess: invalidate,
    }),
  };
}

export function useDepartmentMembers(id: string | null) {
  return useQuery({
    queryKey: ['admin', 'department-members', id],
    enabled: !!id,
    queryFn: async () =>
      unwrap(
        await db()
          .from('department_members')
          .select('user_id, profile:profiles!department_members_user_id_fkey(display_name, avatar_path)')
          .eq('department_id', id!),
      ).map((r) => ({
        id: r.user_id,
        name: r.profile?.display_name || 'Unnamed',
        avatar: r.profile?.avatar_path ?? null,
      })),
  });
}

export function useDepartmentMemberMutations(id: string) {
  const invalidate = useInvalidateAdmin();
  return {
    add: useMutation({
      mutationFn: async (userId: string) => unwrap(await db().from('department_members').insert({ department_id: id, user_id: userId })),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: async (userId: string) =>
        unwrap(await db().from('department_members').delete().eq('department_id', id).eq('user_id', userId)),
      onSuccess: invalidate,
    }),
  };
}

/** Department membership edits from a member's page (needs admin.departments.manage via RLS). */
export function useMemberDepartmentMutations(userId: string) {
  const invalidate = useInvalidateAdmin();
  return {
    add: useMutation({
      mutationFn: async (departmentId: string) =>
        unwrap(await db().from('department_members').insert({ department_id: departmentId, user_id: userId })),
      onSuccess: invalidate,
    }),
    remove: useMutation({
      mutationFn: async (departmentId: string) => {
        const rows = unwrap(
          await db().from('department_members').delete().eq('department_id', departmentId).eq('user_id', userId).select('user_id'),
        );
        if (!rows.length) throw new Error("You can't change this member's departments.");
      },
      onSuccess: invalidate,
    }),
  };
}

// ── groups (admin view: all groups, incl. ones the admin isn't in) ──

// Pass enabled=false without admin.groups.manage: RLS would return only the viewer's own groups.
export function useAllGroups(enabled = true) {
  return useQuery({
    queryKey: ['admin', 'groups'],
    enabled,
    queryFn: async () =>
      unwrap(
        await db()
          .from('groups')
          .select('id, name, description, archived_at, department:departments(name), group_members(count)')
          .order('name'),
      ),
  });
}

export function useGroupMutations() {
  const qc = useQueryClient();
  const invalidate = () => Promise.all([qc.invalidateQueries({ queryKey: ['admin'] }), qc.invalidateQueries({ queryKey: ['groups'] })]);
  return {
    create: useMutation({
      mutationFn: async (g: { name: string; description: string | null; department_id: string | null }) =>
        unwrap(await db().from('groups').insert(g).select('id').single()),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: async ({ id, ...patch }: { id: string } & TablesUpdate<'groups'>) =>
        unwrap(await db().from('groups').update(patch).eq('id', id).select('id').single()),
      onSuccess: invalidate,
    }),
    addMember: useMutation({
      mutationFn: async ({ groupId, userId }: { groupId: string; userId: string }) =>
        unwrap(await db().from('group_members').insert({ group_id: groupId, user_id: userId })),
      onSuccess: invalidate,
    }),
    removeMember: useMutation({
      mutationFn: async ({ groupId, userId }: { groupId: string; userId: string }) => {
        const rows = unwrap(await db().from('group_members').delete().eq('group_id', groupId).eq('user_id', userId).select('user_id'));
        if (!rows.length) throw new Error("You can't remove that member.");
      },
      onSuccess: invalidate,
    }),
  };
}

// ── audit log ──

const AUDIT_PAGE = 50;
const auditQuery = (c: DB) =>
  c
    .from('audit_logs')
    .select('id, action, entity_type, entity_id, metadata, created_at, actor:profiles!audit_logs_actor_id_fkey(display_name, avatar_path)');
export type AuditItem = QueryData<ReturnType<typeof auditQuery>>[number];

export function useAuditLog(filter: string, person: string | null = null, sinceDays: number | null = null) {
  return useInfiniteQuery({
    queryKey: ['admin', 'audit', filter, person, sinceDays],
    initialPageParam: 0,
    getNextPageParam: (last: AuditItem[], all) => (last.length === AUDIT_PAGE ? all.length * AUDIT_PAGE : undefined),
    queryFn: async ({ pageParam }) => {
      let q = auditQuery(db())
        .order('created_at', { ascending: false })
        .range(pageParam, pageParam + AUDIT_PAGE - 1);
      if (filter) q = q.like('entity_type', filter);
      if (person) q = q.eq('actor_id', person);
      if (sinceDays !== null) q = q.gte('created_at', new Date(Date.now() - sinceDays * 86_400_000).toISOString());
      return unwrap(await q);
    },
  });
}

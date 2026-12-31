import { useRouter } from 'expo-router';
import { ListFilter, MailX, Settings2, UserPlus, Users } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RequirePermission } from '@/components/Guard';
import {
  Avatar,
  Banner,
  Button,
  Card,
  ChipSelect,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  PageHeader,
  Screen,
  SearchField,
  SectionTitle,
  Segmented,
  Sheet,
  Txt,
  useLayout,
  useToast,
} from '@/components/ui';
import {
  ROLE_LABEL,
  useAllGroups,
  useCancelInvitation,
  useDepartments,
  useInvitations,
  useMembers,
  useUpdateMember,
  type AdminMember,
} from '@/features/admin/api';
import { AccessHierarchy, MemberStatusBadge, RoleBadge } from '@/features/admin/components';
import { MemberCards, MemberTable } from '@/features/admin/MemberList';
import {
  DEFAULT_FILTERS,
  filterMembers,
  matchesView,
  memberActions,
  memberStats,
  NO_DEPARTMENT,
  type MemberFilters,
  type MemberSort,
  type MemberView,
  type Viewer,
} from '@/features/admin/members';
import { ADMIN_POWERS } from '@/features/admin/wording';
import { formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import type { OrgRole } from '@/lib/permissions';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

// ponytail: admin_list_members returns the whole organization and we page on the
// client. Move filtering/paging into the RPC if an org grows past a few thousand.
const PAGE = 25;

const VIEWS: { value: MemberView; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'super_admin', label: 'Administrators' },
  { value: 'manager', label: 'Managers' },
  { value: 'pending', label: 'Waiting' },
  { value: 'deactivated', label: 'Deactivated' },
];
const SORTS: { value: MemberSort; label: string }[] = [
  { value: 'name', label: 'Name' },
  { value: 'recent', label: 'Recently added' },
  { value: 'last_seen', label: 'Last sign-in' },
];

function MembersScreen() {
  const { can } = useAuth();
  const account = useAccount();
  const router = useRouter();
  const { colors } = useTheme();
  const { isDesktop, isMobile } = useLayout();
  const canInvite = can('admin.members.invite');
  const canDepartments = can('admin.departments.manage');
  const canGroups = can('admin.groups.manage');

  const members = useMembers();
  const invitations = useInvitations(canInvite);
  const departments = useDepartments();
  const groups = useAllGroups(canGroups);
  const cancel = useCancelInvitation();

  const [filters, setFilters] = useState<MemberFilters>(DEFAULT_FILTERS);
  const [page, setPage] = useState(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [actionsFor, setActionsFor] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; email: string } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const toast = useToast();

  const viewer: Viewer = { userId: account.userId, role: account.membership?.role as OrgRole, isPlatformOwner: account.isPlatformOwner };
  const all = members.data ?? [];
  const stats = memberStats(all);
  const list = filterMembers(all, filters);
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  const current = Math.min(page, pages - 1);
  const shown = list.slice(current * PAGE, current * PAGE + PAGE);
  const invited = canInvite ? (invitations.data ?? []) : [];
  const waitingCount = stats.pending + invited.length;
  const onWaitingView = filters.view === 'pending';
  const activeDepartments = (departments.data ?? []).filter((d) => !d.archived_at);
  const activeGroups = (groups.data ?? []).filter((g) => !g.archived_at);
  const filtered = filters.term.trim() !== '' || filters.department !== '' || filters.view !== 'all';

  const update = (patch: Partial<MemberFilters>) => {
    setFilters((f) => ({ ...f, ...patch }));
    setPage(0);
  };
  const open = (m: AdminMember) => router.push({ pathname: '/admin/members/[userId]', params: { userId: m.user_id } });
  const moreFor = (m: AdminMember) => {
    const a = memberActions(viewer, can, m);
    return a.canEditRole || a.canStatus ? () => setActionsFor(m.user_id) : undefined;
  };
  const target = all.find((m) => m.user_id === actionsFor);

  const header = (
    <PageHeader
      title="Members"
      back="/admin"
      actions={
        canInvite ? (
          <Button label="Invite member" icon={UserPlus} size="sm" onPress={() => router.push('/admin/members/invite')} />
        ) : undefined
      }
    />
  );

  if (members.isLoading) {
    return (
      <Screen maxWidth={1200} header={header}>
        <LoadingState label="Loading members" />
      </Screen>
    );
  }
  if (members.error) {
    return (
      <Screen maxWidth={1200} header={header}>
        <ErrorState error={members.error} title="Couldn't load members" onRetry={() => members.refetch()} />
      </Screen>
    );
  }

  const deptNames = [...new Set([...activeDepartments.map((d) => d.name), ...stats.departments])].sort();

  return (
    <Screen maxWidth={1200} header={header} onRefresh={() => members.refetch()} refreshing={members.isRefetching}>
      {/* Every number comes from data this user is allowed to read. */}
      <Txt variant="bodySmall" tone="subtle" aria-live="polite">
        {stats.active} active · {waitingCount} waiting · {stats.deactivated} deactivated
        {canDepartments && departments.data
          ? ` · ${activeDepartments.length} ${activeDepartments.length === 1 ? 'department' : 'departments'}`
          : ''}
        {canGroups && groups.data ? ` · ${activeGroups.length} ${activeGroups.length === 1 ? 'chat' : 'chats'}` : ''}
      </Txt>

      <View style={{ gap: space.md }}>
        <View style={[styles.toolbar, isMobile && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={{ flexShrink: 1, minWidth: 0 }}>
            <Segmented
              label="Member view"
              value={filters.view}
              onChange={(view) => update({ view })}
              options={VIEWS.map((v) => ({
                ...v,
                count: v.value === 'pending' ? waitingCount : all.filter((m) => matchesView(m, v.value)).length,
              }))}
            />
          </View>
          <View style={[styles.searchRow, !isMobile && { width: 360 }]}>
            <View style={{ flex: 1 }}>
              <SearchField
                value={filters.term}
                onChangeText={(term) => update({ term })}
                placeholder="Search name, email or job title"
                label="Search members"
              />
            </View>
            <IconButton
              icon={ListFilter}
              label={`Filters and sort${filters.department ? ', department filter on' : ''}`}
              onPress={() => setFiltersOpen(true)}
              variant="surface"
              badge={filters.department ? 1 : undefined}
              badgeInLabel
            />
          </View>
        </View>

        {(filtered || filters.sort !== 'name') && !(onWaitingView && !filters.term && !filters.department) ? (
          <View style={styles.resultRow}>
            <Txt variant="caption" tone="subtle" aria-live="polite">
              {list.length === all.length
                ? `${all.length} ${all.length === 1 ? 'member' : 'members'}`
                : `${list.length} of ${all.length} members`}
              {filters.department ? ` · ${filters.department === NO_DEPARTMENT ? 'No department' : filters.department}` : ''}
              {filters.sort !== 'name' ? ` · sorted by ${SORTS.find((s) => s.value === filters.sort)?.label.toLowerCase()}` : ''}
            </Txt>
            {list.length > 0 && (filtered || filters.sort !== 'name') ? (
              <Button label="Clear filters" variant="ghost" size="sm" onPress={() => update(DEFAULT_FILTERS)} />
            ) : null}
          </View>
        ) : null}

        {onWaitingView && canInvite ? (
          <View>
            <SectionTitle title={`Invited · ${invited.length}`} />
            {invitations.isLoading ? (
              <LoadingState label="Loading invitations" />
            ) : invitations.error ? (
              <ErrorState error={invitations.error} title="Couldn't load invitations" onRetry={() => invitations.refetch()} />
            ) : invited.length ? (
              <Card list>
                {invited.map((i, idx) => (
                  <View
                    key={i.id}
                    style={[styles.invite, idx > 0 && { borderTopWidth: 1, borderTopColor: colors.borderSubtle }]}
                    accessibilityLabel={`Invitation for ${i.email}`}
                  >
                    <Avatar name={i.email} size={32} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt variant="label" numberOfLines={1}>
                        {i.email}
                      </Txt>
                      <Txt variant="caption" tone="subtle" numberOfLines={1}>
                        {[ROLE_LABEL[i.role as OrgRole] ?? i.role, i.job_title, `invited ${formatRelative(i.created_at)}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </Txt>
                    </View>
                    <IconButton
                      icon={MailX}
                      label={`Cancel invitation for ${i.email}`}
                      onPress={() => setCancelling({ id: i.id, email: i.email })}
                    />
                  </View>
                ))}
              </Card>
            ) : (
              <Txt variant="bodySmall" tone="subtle">
                No invitations waiting. People you invite appear here until they accept.
              </Txt>
            )}
            <SectionTitle title={`To activate · ${list.length}`} />
          </View>
        ) : null}

        {!all.length ? (
          <EmptyState
            icon={Users}
            title="No members yet"
            body={canInvite ? 'Invite your first teammate to get started.' : undefined}
            action={canInvite ? { label: 'Invite member', onPress: () => router.push('/admin/members/invite') } : undefined}
          />
        ) : !list.length && onWaitingView && !filters.term && !filters.department ? (
          <Txt variant="bodySmall" tone="subtle">
            Nobody is waiting to be activated.
          </Txt>
        ) : !list.length ? (
          <EmptyState
            icon={Users}
            title="No matching members"
            body="Try a different search or clear the filters."
            action={{ label: 'Clear filters', onPress: () => update(DEFAULT_FILTERS) }}
          />
        ) : isDesktop ? (
          <MemberTable members={shown} onOpen={open} moreFor={moreFor} />
        ) : (
          <MemberCards members={shown} onOpen={open} moreFor={moreFor} />
        )}

        {list.length > PAGE ? (
          <View style={styles.pager}>
            <Txt variant="caption" tone="subtle" numeric>
              Showing {current * PAGE + 1}–{current * PAGE + shown.length} of {list.length}
            </Txt>
            <View style={{ flexDirection: 'row', gap: space.xs }}>
              <Button label="Previous" size="sm" variant="secondary" disabled={current === 0} onPress={() => setPage(current - 1)} />
              <Button label="Next" size="sm" variant="secondary" disabled={current >= pages - 1} onPress={() => setPage(current + 1)} />
            </View>
          </View>
        ) : null}
      </View>

      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        <Button label="How access works" variant="ghost" size="sm" onPress={() => setHelpOpen(true)} />
        {canDepartments ? (
          <Button label="Departments" icon={Settings2} variant="ghost" size="sm" onPress={() => router.push('/admin/departments')} />
        ) : null}
      </View>
      <Sheet visible={helpOpen} onClose={() => setHelpOpen(false)} title="How access works">
        <AccessHierarchy />
      </Sheet>

      <Sheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter and sort"
        footer={
          <>
            <Button label="Clear" variant="ghost" onPress={() => update({ department: '', sort: 'name' })} />
            <Button label="Done" onPress={() => setFiltersOpen(false)} />
          </>
        }
      >
        <ChipSelect
          label="Department"
          value={filters.department}
          onChange={(department) => update({ department })}
          options={[
            { value: '', label: 'Any' },
            ...deptNames.map((n) => ({ value: n, label: n })),
            { value: NO_DEPARTMENT, label: 'No department' },
          ]}
        />
        <ChipSelect label="Sort by" value={filters.sort} onChange={(sort) => update({ sort })} options={SORTS} />
      </Sheet>

      {target ? <MemberActions key={target.user_id} member={target} viewer={viewer} onClose={() => setActionsFor(null)} /> : null}

      <ConfirmDialog
        visible={!!cancelling}
        title="Cancel invitation?"
        body={`${cancelling?.email} won't be able to use their invitation link. If they never signed in, their pending account is deactivated.`}
        confirmLabel="Cancel invitation"
        destructive
        onClose={() => setCancelling(null)}
        onConfirm={async () => {
          // No `cancelling!.id`: the React Compiler would read it during render while it's null.
          if (!cancelling) return;
          await cancel.mutateAsync(cancelling.id);
          toast('Invitation cancelled');
        }}
      />
    </Screen>
  );
}

type Pending = { kind: 'role'; role: OrgRole } | { kind: 'status'; status: 'active' | 'deactivated' };

/** Quick role/status changes for one member. The sheet and its confirm dialog never stack. */
function MemberActions({ member, viewer, onClose }: { member: AdminMember; viewer: Viewer; onClose: () => void }) {
  const { can } = useAuth();
  const router = useRouter();
  const update = useUpdateMember(member.user_id);
  const toast = useToast();
  const [confirm, setConfirm] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const a = memberActions(viewer, can, member);
  const name = member.display_name || member.email;

  const chooseRole = (role: OrgRole) => {
    if (role === member.role) return;
    // Granting or removing super admin is high impact: confirm first.
    if (role === 'super_admin' || member.role === 'super_admin') {
      setConfirm({ kind: 'role', role });
      return;
    }
    setError(null);
    update
      .mutateAsync({ role })
      .then(() => toast('Role changed'))
      .catch((e: unknown) => setError(errorMessage(e)));
  };

  const confirmCopy = !confirm
    ? null
    : confirm.kind === 'role'
      ? confirm.role === 'super_admin'
        ? {
            title: `Make ${name} an administrator?`,
            body: ADMIN_POWERS,
            label: 'Make administrator',
            destructive: false,
          }
        : {
            title: `Remove administrator role from ${name}?`,
            body: `They become a ${ROLE_LABEL[confirm.role].toLowerCase()} and keep only the permissions explicitly granted to them.`,
            label: 'Remove administrator role',
            destructive: true,
          }
      : confirm.status === 'deactivated'
        ? {
            title: `Deactivate ${name}?`,
            body: 'They lose access immediately, including any open session. Their messages and tasks are kept and you can reactivate them later.',
            label: 'Deactivate',
            destructive: true,
          }
        : {
            title: `Activate ${name}?`,
            body: 'They can sign in and use the parts of Daymark and the chats they have access to.',
            label: 'Activate',
            destructive: false,
          };

  return (
    <>
      <Sheet
        visible={!confirm}
        onClose={onClose}
        title={name}
        footer={
          <Button
            label="Open full details"
            variant="secondary"
            onPress={() => {
              onClose();
              router.push({ pathname: '/admin/members/[userId]', params: { userId: member.user_id } });
            }}
          />
        }
      >
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          <RoleBadge role={member.role} owner={member.is_platform_owner} />
          <MemberStatusBadge status={member.status} />
        </View>
        {error ? <Banner message={error} /> : null}
        {a.canEditRole ? (
          <ChipSelect
            label="Role"
            value={member.role}
            onChange={chooseRole}
            options={a.roleOptions.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
          />
        ) : null}
        {update.isPending ? <LoadingState label="Saving" /> : null}
        {a.canStatus ? (
          member.status === 'active' ? (
            <Button
              label="Deactivate member"
              variant="destructive"
              onPress={() => setConfirm({ kind: 'status', status: 'deactivated' })}
              style={{ alignSelf: 'flex-start' }}
            />
          ) : (
            <Button
              label={member.status === 'pending' ? 'Activate member' : 'Reactivate member'}
              onPress={() => setConfirm({ kind: 'status', status: 'active' })}
              style={{ alignSelf: 'flex-start' }}
            />
          )
        ) : null}
        <Txt variant="caption" tone="subtle">
          Permissions, chats and departments are on the full details page. Every change is recorded in the audit log.
        </Txt>
      </Sheet>
      <ConfirmDialog
        visible={!!confirm}
        title={confirmCopy?.title ?? ''}
        body={confirmCopy?.body ?? ''}
        confirmLabel={confirmCopy?.label ?? ''}
        destructive={confirmCopy?.destructive}
        onClose={() => setConfirm(null)}
        onConfirm={async () => {
          if (!confirm) return;
          await update.mutateAsync(confirm.kind === 'role' ? { role: confirm.role } : { status: confirm.status });
          toast(confirm.kind === 'role' ? 'Role changed' : confirm.status === 'deactivated' ? 'Member deactivated' : 'Member activated');
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  toolbar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  resultRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 32 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' },
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    minHeight: 60,
  },
});

export default function MembersRoute() {
  return (
    <RequirePermission perm="admin.members.read">
      <MembersScreen />
    </RequirePermission>
  );
}

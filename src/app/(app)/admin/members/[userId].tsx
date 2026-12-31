import { useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronUp, ShieldAlert, X } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { NoAccess, RequirePermission } from '@/components/Guard';
import {
  Avatar,
  Badge,
  Banner,
  Button,
  Card,
  ChipSelect,
  ConfirmDialog,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  PageHeader,
  Screen,
  SectionTitle,
  TextField,
  Toggle,
  Txt,
  useToast,
} from '@/components/ui';
import { PickerField } from '@/components/ui/Picker';
import {
  ROLE_LABEL,
  useAllGroups,
  useDepartments,
  useGrantMutations,
  useGroupMutations,
  useMemberAccess,
  useMemberDepartmentMutations,
  useMembers,
  useUpdateMember,
  type AdminMember,
} from '@/features/admin/api';
import { MemberStatusBadge, RoleBadge } from '@/features/admin/components';
import { memberActions } from '@/features/admin/members';
import { ADMIN_POWERS } from '@/features/admin/wording';
import { formatRelative } from '@/lib/dates';
import { errorMessage, UserFacingError } from '@/lib/errors';
import {
  effectivePermissions,
  PERMISSION_GROUPS,
  ACCESS_PRESETS,
  matchPreset,
  presetResultMessage,
  type PresetKey,
  visibleNav,
  type OrgRole,
  type Permission,
} from '@/lib/permissions';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

const NAV_LABEL: Record<string, string> = {
  home: 'Home',
  chats: 'Chats',
  tasks: 'Tasks',
  calendar: 'Calendar',
  approvals: 'Approvals',
  notifications: 'Notifications',
  admin: 'Administration',
};
const PERM_LABEL = new Map(PERMISSION_GROUPS.flatMap((g) => g.items.map((i) => [i.key, i.label] as const)));
const SCOPABLE = PERMISSION_GROUPS.flatMap((g) => g.items.filter((i) => i.groupScopable));

function MemberScreen() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const members = useMembers();
  if (members.isLoading) return <LoadingState />;
  if (members.error) return <ErrorState error={members.error} onRetry={() => members.refetch()} />;
  const member = members.data?.find((m) => m.user_id === userId);
  if (!member) return <NoAccess what="member" />;
  return <MemberDetail member={member} />;
}

function MemberDetail({ member }: { member: AdminMember }) {
  const account = useAccount();
  const { can } = useAuth();
  const { colors } = useTheme();
  const update = useUpdateMember(member.user_id);
  const access = useMemberAccess(member.user_id);
  const grants = useGrantMutations(member.user_id);
  const canGroups = can('admin.groups.manage');
  const canDepartments = can('admin.departments.manage');
  // Grant-only admins still need their own groups for group-scoped permissions.
  const allGroups = useAllGroups(canGroups || can('admin.permissions.manage'));
  const groupM = useGroupMutations();
  const departments = useDepartments();
  const deptM = useMemberDepartmentMutations(member.user_id);
  const [addDept, setAddDept] = useState<string | null>(null);
  const [confirmRole, setConfirmRole] = useState<OrgRole | null>(null);
  const [jobTitle, setJobTitle] = useState(member.job_title ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirmStatus, setConfirmStatus] = useState<'active' | 'deactivated' | null>(null);
  const [scopePerm, setScopePerm] = useState<string | null>(null);
  const [scopeGroup, setScopeGroup] = useState<string | null>(null);
  const [addGroup, setAddGroup] = useState<string | null>(null);
  const [customize, setCustomize] = useState(false);
  const [removing, setRemoving] = useState<{ title: string; body: string; action: () => Promise<unknown> } | null>(null);
  const toast = useToast();

  // Platform Owner and super admins are protected (also enforced by org_members_guard).
  const { self, locked, canEditRole, canEditTitle, canStatus, canGrant, roleOptions } = memberActions(
    { userId: account.userId, role: account.membership?.role as OrgRole, isPlatformOwner: account.isPlatformOwner },
    can,
    member,
  );
  const memberDepts = (departments.data ?? []).filter((d) => member.departments.includes(d.name));

  const grantList = useMemo(() => access.data?.grants ?? [], [access.data]);
  const orgWide = new Map(grantList.filter((g) => g.group_id === null).map((g) => [g.permission, g.id]));
  const scoped = grantList.filter((g) => g.group_id !== null);
  const isSuperTarget = member.role === 'super_admin';
  const preset = matchPreset(orgWide.keys());
  const presetDef = ACCESS_PRESETS.find((p) => p.key === preset);
  const applyPreset = (key: PresetKey) => {
    const def = ACCESS_PRESETS.find((p) => p.key === key);
    if (!def) return;
    // Only what is missing, and only what this admin may delegate (the server re-checks).
    const missing = def.perms.filter((p) => !orgWide.has(p));
    const allowed = missing.filter((p) => can(p, null, true));
    run(async () => {
      if (allowed.length) await grants.grant.mutateAsync(allowed.map((permission) => ({ permission, group_id: null })));
      if (allowed.length < missing.length)
        throw new UserFacingError('Some of these permissions are ones you do not hold yourself, so you cannot give them.');
      toast(presetResultMessage(def.label, allowed.length));
    });
  };
  const effective = useMemo(() => visibleNav(effectivePermissions(member.role, grantList)), [member.role, grantList]);

  const run = (fn: () => Promise<unknown>) => {
    setError(null);
    fn().catch((e: unknown) => setError(errorMessage(e)));
  };

  return (
    <Screen
      maxWidth={760}
      header={<PageHeader title={member.display_name || member.email} subtitle={member.email} back="/admin/members" />}
    >
      {error ? <Banner message={error} /> : null}
      {locked ? <Banner tone="warning" message="This is the workspace owner. Only they can change their role, status or access." /> : null}
      {self ? <Banner tone="info" message="You can't change your own role, status or access." /> : null}

      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
          <Avatar name={member.display_name || member.email} path={member.avatar_path} size={48} />
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <RoleBadge role={member.role} owner={member.is_platform_owner} />
              <MemberStatusBadge status={member.status} />
            </View>
            <Txt variant="caption" tone="subtle">
              {member.last_sign_in_at ? `Last signed in ${formatRelative(member.last_sign_in_at)}` : 'Has not signed in yet'}
              {member.departments.length ? ` · ${member.departments.join(', ')}` : ''}
            </Txt>
          </View>
        </View>
        {canEditRole ? (
          <ChipSelect
            label="Role"
            value={member.role}
            onChange={(r: OrgRole) => {
              if (r === member.role) return;
              // Granting or removing super admin is high impact: confirm first.
              if (r === 'super_admin' || member.role === 'super_admin') setConfirmRole(r);
              else
                run(async () => {
                  await update.mutateAsync({ role: r });
                  toast('Role changed');
                });
            }}
            options={roleOptions.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
          />
        ) : null}
        {canEditTitle ? (
          <>
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <TextField label="Job title" value={jobTitle} onChangeText={setJobTitle} maxLength={80} />
              </View>
              <Button
                label="Save"
                variant="secondary"
                disabled={jobTitle === (member.job_title ?? '')}
                loading={update.isPending}
                onPress={() =>
                  run(async () => {
                    await update.mutateAsync({ job_title: jobTitle.trim() || null });
                    toast('Job title saved');
                  })
                }
              />
            </View>
          </>
        ) : null}
      </Card>

      <View>
        <SectionTitle title="What they can use" />
        <Card>
          <Txt variant="bodySmall" tone="muted">
            {member.status !== 'active' ? 'Nothing while not active. Once active: ' : 'They can open: '}
            {effective.map((k) => NAV_LABEL[k]).join(', ') || 'Home only'}.
          </Txt>
          {isSuperTarget ? (
            <Txt variant="bodySmall" tone="muted">
              Administrators can use every part of Daymark through their role.
            </Txt>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                <Txt variant="label">Access set:</Txt>
                <Badge
                  label={preset === 'custom' ? 'Custom' : preset === 'none' ? 'Nothing extra yet' : (presetDef?.label ?? '')}
                  tone={preset === 'custom' || preset === 'none' ? 'neutral' : 'info'}
                />
              </View>
              {canGrant ? (
                <View style={{ gap: space.xs }}>
                  <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                    {ACCESS_PRESETS.map((p) => (
                      <Button
                        key={p.key}
                        label={p.label}
                        size="sm"
                        variant={preset === p.key ? 'ink' : 'secondary'}
                        disabled={grants.grant.isPending || preset === p.key}
                        accessibilityHint={p.description}
                        onPress={() => applyPreset(p.key)}
                      />
                    ))}
                  </View>
                  <Txt variant="caption" tone="subtle">
                    {ACCESS_PRESETS.map((p) => `${p.label}: ${p.description.toLowerCase()}`).join('. ')}. Choosing a set adds what's
                    missing; remove single permissions under "Customize".
                  </Txt>
                </View>
              ) : null}
            </>
          )}
          <Txt variant="caption" tone="subtle">
            A chat's messages and tasks also need membership in that chat.
          </Txt>
          {!isSuperTarget ? (
            <Button
              label={customize ? 'Hide individual permissions' : 'Customize individual permissions'}
              icon={customize ? ChevronUp : ChevronDown}
              variant="ghost"
              size="sm"
              onPress={() => setCustomize((c) => !c)}
              style={{ alignSelf: 'flex-start' }}
            />
          ) : null}
        </Card>
      </View>

      {customize && !isSuperTarget ? (
        <View>
          <SectionTitle title="Individual permissions" />
          <Card>
            {isSuperTarget ? <Txt tone="muted">Administrators can use every part of Daymark through their role.</Txt> : null}
            {access.isLoading ? <LoadingState /> : null}
            {!isSuperTarget
              ? PERMISSION_GROUPS.map((g) => (
                  <View key={g.title} style={{ gap: 2 }}>
                    <Txt variant="label" tone="muted">
                      {g.title}
                    </Txt>
                    {g.items.map((i) => {
                      const grantId = orgWide.get(i.key);
                      const mayDelegate = can(i.key, null, true);
                      return (
                        <View key={i.key} style={styles.toggle}>
                          <View style={{ flex: 1 }}>
                            <Txt>{i.label}</Txt>
                            {canGrant && !mayDelegate ? (
                              <Txt variant="caption" tone="subtle">
                                You can't grant this
                              </Txt>
                            ) : null}
                          </View>
                          <Toggle
                            value={!!grantId}
                            label={`${i.label} for everything`}
                            disabled={!canGrant || !mayDelegate || grants.grant.isPending || grants.revoke.isPending}
                            onValueChange={(v) =>
                              run(async () => {
                                await (v
                                  ? grants.grant.mutateAsync([{ permission: i.key, group_id: null }])
                                  : grants.revoke.mutateAsync(grantId!));
                                toast(`${i.label}: ${v ? 'on' : 'off'}`);
                              })
                            }
                          />
                        </View>
                      );
                    })}
                  </View>
                ))
              : null}
          </Card>
        </View>
      ) : null}

      {customize && !isSuperTarget ? (
        <View>
          <SectionTitle title="Only in a specific chat" />
          <Card>
            <Txt variant="bodySmall" tone="subtle">
              Give a permission only inside one chat, e.g. approve tasks in “Production”.
            </Txt>
            {scoped.map((g) => (
              <ListRow
                key={g.id}
                title={PERM_LABEL.get(g.permission as Permission) ?? g.permission}
                subtitle={`Only in ${g.grp?.name ?? 'a chat'}`}
                trailing={
                  canGrant ? (
                    <IconButton
                      icon={X}
                      label="Revoke"
                      onPress={() =>
                        setRemoving({
                          title: 'Remove this permission?',
                          body: `${PERM_LABEL.get(g.permission as Permission) ?? g.permission}, only in ${g.grp?.name ?? 'this chat'}. It stops working straight away.`,
                          action: () => grants.revoke.mutateAsync(g.id),
                        })
                      }
                    />
                  ) : null
                }
              />
            ))}
            {canGrant ? (
              <>
                <PickerField
                  label="Permission"
                  value={scopePerm}
                  onChange={setScopePerm}
                  options={SCOPABLE.map((i) => ({ value: i.key, label: i.label }))}
                />
                <PickerField
                  label="Chat"
                  value={scopeGroup}
                  onChange={setScopeGroup}
                  options={(allGroups.data ?? []).filter((x) => !x.archived_at).map((x) => ({ value: x.id, label: x.name }))}
                />
                <Button
                  label="Add chat access"
                  variant="secondary"
                  disabled={!scopePerm || !scopeGroup}
                  loading={grants.grant.isPending}
                  onPress={() =>
                    run(async () => {
                      await grants.grant.mutateAsync([{ permission: scopePerm as Permission, group_id: scopeGroup }]);
                      setScopePerm(null);
                      toast('Chat access added');
                    })
                  }
                  style={{ alignSelf: 'flex-start' }}
                />
              </>
            ) : null}
          </Card>
        </View>
      ) : null}

      <View>
        <SectionTitle title="Chats" />
        <Card>
          {(access.data?.groups ?? []).map((g) => (
            <ListRow
              key={g.group_id}
              title={g.grp?.name ?? 'Chat'}
              trailing={
                canGroups ? (
                  <IconButton
                    icon={X}
                    label={`Remove from ${g.grp?.name}`}
                    onPress={() =>
                      setRemoving({
                        title: `Remove from ${g.grp?.name ?? 'this chat'}?`,
                        body: 'They will immediately lose access to this chat, its messages and its tasks.',
                        action: () => groupM.removeMember.mutateAsync({ groupId: g.group_id, userId: member.user_id }),
                      })
                    }
                  />
                ) : null
              }
            />
          ))}
          {!access.data?.groups.length ? <Txt tone="subtle">Not in any chat.</Txt> : null}
          {canGroups ? (
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <PickerField
                  label="Add to chat"
                  value={addGroup}
                  onChange={setAddGroup}
                  options={(allGroups.data ?? [])
                    .filter((x) => !x.archived_at && !(access.data?.groups ?? []).some((g) => g.group_id === x.id))
                    .map((x) => ({ value: x.id, label: x.name }))}
                />
              </View>
              <Button
                label="Add"
                disabled={!addGroup}
                loading={groupM.addMember.isPending}
                onPress={() =>
                  run(async () => {
                    await groupM.addMember.mutateAsync({ groupId: addGroup!, userId: member.user_id });
                    setAddGroup(null);
                    toast('Added to the chat');
                  })
                }
              />
            </View>
          ) : null}
        </Card>
      </View>

      <View>
        <SectionTitle title="Departments" />
        <Card>
          <Txt variant="bodySmall" tone="subtle">
            Departments organize people. They don’t give access to any chat’s messages or tasks.
          </Txt>
          {departments.isLoading ? <LoadingState /> : null}
          {memberDepts.map((d) => (
            <ListRow
              key={d.id}
              title={d.name}
              trailing={
                canDepartments ? (
                  <IconButton
                    icon={X}
                    label={`Remove from ${d.name}`}
                    onPress={() =>
                      setRemoving({
                        title: `Remove from ${d.name}?`,
                        body: "Departments organize people, so this doesn't change what they can use.",
                        action: () => deptM.remove.mutateAsync(d.id),
                      })
                    }
                  />
                ) : null
              }
            />
          ))}
          {!member.departments.length ? <Txt tone="subtle">Not in any department.</Txt> : null}
          {canDepartments ? (
            <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}>
                <PickerField
                  label="Add to department"
                  value={addDept}
                  onChange={setAddDept}
                  options={(departments.data ?? [])
                    .filter((d) => !d.archived_at && !member.departments.includes(d.name))
                    .map((d) => ({ value: d.id, label: d.name }))}
                />
              </View>
              <Button
                label="Add"
                disabled={!addDept}
                loading={deptM.add.isPending}
                onPress={() =>
                  run(async () => {
                    if (!addDept) return;
                    await deptM.add.mutateAsync(addDept);
                    setAddDept(null);
                    toast('Added to the department');
                  })
                }
              />
            </View>
          ) : null}
        </Card>
      </View>

      {canStatus ? (
        member.status === 'active' ? (
          <Button label="Deactivate member" variant="destructive" onPress={() => setConfirmStatus('deactivated')} />
        ) : (
          <Button
            label={member.status === 'pending' ? 'Activate member' : 'Reactivate member'}
            onPress={() => setConfirmStatus('active')}
          />
        )
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <ShieldAlert size={14} color={colors.textSubtle} />
        <Txt variant="caption" tone="subtle" style={{ flex: 1 }}>
          Every change here is recorded in the audit log.
        </Txt>
      </View>

      <ConfirmDialog
        visible={!!removing}
        title={removing?.title ?? ''}
        body={removing?.body ?? ''}
        confirmLabel="Remove"
        destructive
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          await removing.action();
          toast('Removed');
        }}
      />
      <ConfirmDialog
        visible={!!confirmStatus}
        title={confirmStatus === 'deactivated' ? 'Deactivate this member?' : 'Activate this member?'}
        body={
          confirmStatus === 'deactivated'
            ? 'They lose access immediately, including any open session. Their messages and tasks are kept.'
            : 'They will be able to sign in and use the parts of Daymark and the chats they have access to.'
        }
        confirmLabel={confirmStatus === 'deactivated' ? 'Deactivate' : 'Activate'}
        destructive={confirmStatus === 'deactivated'}
        onClose={() => setConfirmStatus(null)}
        onConfirm={async () => {
          // No `confirmStatus!`: the React Compiler would read it during render while it's null.
          if (!confirmStatus) return;
          await update.mutateAsync({ status: confirmStatus });
          toast(confirmStatus === 'deactivated' ? 'Member deactivated' : 'Member activated');
        }}
      />
      <ConfirmDialog
        visible={!!confirmRole}
        title={confirmRole === 'super_admin' ? 'Make this member an administrator?' : 'Remove the administrator role?'}
        body={
          confirmRole === 'super_admin'
            ? ADMIN_POWERS
            : `They become a ${confirmRole ? ROLE_LABEL[confirmRole].toLowerCase() : 'member'} and keep only the permissions explicitly granted to them.`
        }
        confirmLabel={confirmRole === 'super_admin' ? 'Make administrator' : 'Remove administrator role'}
        destructive={confirmRole !== 'super_admin'}
        onClose={() => setConfirmRole(null)}
        onConfirm={async () => {
          if (!confirmRole) return;
          await update.mutateAsync({ role: confirmRole });
          toast('Role changed');
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
});

export default function MemberRoute() {
  return (
    <RequirePermission perm="admin.members.read">
      <MemberScreen />
    </RequirePermission>
  );
}

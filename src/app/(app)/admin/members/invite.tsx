import { useRouter } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { RequirePermission } from '@/components/Guard';
import {
  Banner,
  Button,
  Card,
  Checkbox,
  ChipSelect,
  ConfirmDialog,
  PageHeader,
  Screen,
  SectionTitle,
  TextField,
  Txt,
} from '@/components/ui';
import { useAllGroups, useDepartments, useInvite } from '@/features/admin/api';
import { ADMIN_POWERS } from '@/features/admin/wording';
import { useMyGroups } from '@/features/tasks/api';
import { errorMessage } from '@/lib/errors';
import {
  ACCESS_PRESETS,
  matchPreset,
  PERMISSION_GROUPS,
  STARTER_MEMBER_ACCESS,
  type OrgRole,
  type Permission,
  type PresetKey,
} from '@/lib/permissions';
import { validateEmail } from '@/lib/validation';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

function InviteScreen() {
  const account = useAccount();
  const { can } = useAuth();
  const router = useRouter();
  const invite = useInvite();
  const isSuper = account.membership?.role === 'super_admin';
  // Admins can add to any group; others only to groups they manage and belong to.
  const allGroups = useAllGroups(can('admin.groups.manage'));
  // Departments need admin.departments.manage (enforced by invitations_guard).
  const canDepartments = can('admin.departments.manage');
  const departments = useDepartments();
  const departmentOptions = canDepartments ? (departments.data ?? []).filter((d) => !d.archived_at) : [];
  const myGroups = useMyGroups();
  const groupOptions = can('admin.groups.manage')
    ? (allGroups.data ?? []).filter((g) => !g.archived_at).map((g) => ({ id: g.id, name: g.name }))
    : (myGroups.data ?? []).filter((g) => can('chat.manage_members', g.id));

  const [email, setEmail] = useState('');
  const [role, setRole] = useState<OrgRole>('member');
  const [jobTitle, setJobTitle] = useState('');
  // Only permissions the inviter holds org-wide can be delegated (server enforces).
  const delegable = (p: Permission) => can(p, null, true);
  const [perms, setPerms] = useState<Permission[]>(STARTER_MEMBER_ACCESS.filter(delegable));
  const [customize, setCustomize] = useState(false);
  const matched = matchPreset(perms);
  const presetValue: PresetKey | 'custom' = matched === 'none' ? 'custom' : matched;
  const [groups, setGroups] = useState<string[]>([]);
  const [depts, setDepts] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [emailError, setEmailError] = useState<string>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const send = async () => {
    await invite.mutateAsync({
      email: email.trim().toLowerCase(),
      role,
      job_title: jobTitle.trim(),
      initial_permissions: role === 'super_admin' ? [] : perms,
      initial_group_ids: groups,
      initial_department_ids: depts,
    });
    setSent(email.trim());
  };

  const validate = () => {
    const e = validateEmail(email);
    setEmailError(e);
    setFormError(null);
    if (e || invite.isPending) return;
    // Administrator is the most powerful assignable role: review before sending.
    if (role === 'super_admin') setReviewing(true);
    else send().catch((err: unknown) => setFormError(errorMessage(err)));
  };

  if (sent) {
    return (
      <Screen maxWidth={640} header={<PageHeader title="Invitation sent" back="/admin/members" />}>
        <Banner tone="success" message={`We emailed an invitation to ${sent}. They'll appear as Active once they accept.`} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button label="Back to members" variant="secondary" onPress={() => router.replace('/admin/members')} />
          <Button
            label="Invite someone else"
            onPress={() => {
              setSent(null);
              setEmail('');
              setJobTitle('');
              setDepts([]);
              setGroups([]);
            }}
          />
        </View>
      </Screen>
    );
  }

  return (
    <Screen maxWidth={640} header={<PageHeader title="Invite a member" back="/admin/members" />}>
      {formError ? <Banner message={formError} /> : null}
      <Card>
        <TextField
          label="Work email"
          value={email}
          onChangeText={setEmail}
          error={emailError}
          autoCapitalize="none"
          keyboardType="email-address"
          autoComplete="email"
        />
        <ChipSelect
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { value: 'member', label: 'Member' },
            { value: 'manager', label: 'Manager' },
            ...(isSuper ? [{ value: 'super_admin' as const, label: 'Administrator' }] : []),
          ]}
        />
        <Txt variant="caption" tone="subtle">
          {role === 'super_admin'
            ? ADMIN_POWERS
            : 'Managers and members only get the access you choose below. The role alone grants nothing.'}
        </Txt>
      </Card>

      {role !== 'super_admin' ? (
        <View>
          <SectionTitle title="What can they use?" />
          <Card>
            <ChipSelect
              label="Access set"
              value={presetValue}
              onChange={(k: PresetKey | 'custom') => {
                if (k === 'custom') {
                  setCustomize(true);
                  return;
                }
                const def = ACCESS_PRESETS.find((p) => p.key === k);
                if (def) setPerms(def.perms.filter(delegable));
              }}
              options={[...ACCESS_PRESETS.map((p) => ({ value: p.key, label: p.label })), { value: 'custom' as const, label: 'Custom' }]}
            />
            <Txt variant="caption" tone="subtle">
              {ACCESS_PRESETS.map((p) => `${p.label}: ${p.description.toLowerCase()}`).join('. ')}.
            </Txt>
            <Button
              label={customize ? 'Hide individual permissions' : 'Customize individual permissions'}
              variant="ghost"
              size="sm"
              onPress={() => setCustomize((c) => !c)}
              style={{ alignSelf: 'flex-start' }}
            />
            {customize
              ? PERMISSION_GROUPS.filter((g) => g.title !== 'Administration').map((g) => (
                  <View key={g.title} style={{ gap: 2 }}>
                    <Txt variant="label" tone="muted">
                      {g.title}
                    </Txt>
                    {g.items.map((i) => (
                      <View key={i.key} style={{ flexDirection: 'row', alignItems: 'center' }}>
                        <Checkbox
                          label={i.label}
                          checked={perms.includes(i.key)}
                          disabled={!delegable(i.key)}
                          onChange={() => setPerms((p) => toggle(p, i.key))}
                        />
                        <Txt tone={delegable(i.key) ? 'default' : 'subtle'} style={{ flex: 1 }}>
                          {i.label}
                          {!delegable(i.key) ? ' (you don’t have this)' : ''}
                        </Txt>
                      </View>
                    ))}
                  </View>
                ))
              : null}
          </Card>
        </View>
      ) : null}

      <View>
        <SectionTitle title="Chats" />
        <Card>
          {groupOptions.length ? (
            groupOptions.map((g) => (
              <View key={g.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Checkbox label={`Add to ${g.name}`} checked={groups.includes(g.id)} onChange={() => setGroups((s) => toggle(s, g.id))} />
                <Txt style={{ flex: 1 }}>{g.name}</Txt>
              </View>
            ))
          ) : (
            <Txt tone="subtle">There are no chats you can add people to.</Txt>
          )}
        </Card>
      </View>
      <Button
        label={moreOpen ? 'Fewer options' : 'More options'}
        icon={moreOpen ? ChevronUp : ChevronDown}
        variant="ghost"
        size="sm"
        accessibilityHint="Shows job title and departments"
        onPress={() => setMoreOpen((o) => !o)}
        style={{ alignSelf: 'flex-start' }}
      />
      {moreOpen ? (
        <>
          <Card>
            <TextField label="Job title (optional)" value={jobTitle} onChangeText={setJobTitle} maxLength={80} />
          </Card>
          {departmentOptions.length ? (
            <View>
              <SectionTitle title="Departments" />
              <Card>
                <Txt variant="caption" tone="subtle">
                  Organizes people only. Choosing a department doesn’t add them to any chat.
                </Txt>
                {departmentOptions.map((d) => (
                  <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <Checkbox label={`Add to ${d.name}`} checked={depts.includes(d.id)} onChange={() => setDepts((s) => toggle(s, d.id))} />
                    <Txt style={{ flex: 1 }}>{d.name}</Txt>
                  </View>
                ))}
              </Card>
            </View>
          ) : null}
        </>
      ) : null}
      <Button label="Send invitation" onPress={validate} loading={invite.isPending} />
      <ConfirmDialog
        visible={reviewing}
        title="Invite an administrator?"
        body={`You're inviting ${email.trim()} as an administrator. ${ADMIN_POWERS}`}
        confirmLabel="Send invitation"
        onClose={() => setReviewing(false)}
        onConfirm={send}
      />
    </Screen>
  );
}

export default function InviteRoute() {
  return (
    <RequirePermission perm="admin.members.invite">
      <InviteScreen />
    </RequirePermission>
  );
}

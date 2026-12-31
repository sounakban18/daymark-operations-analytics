import { useRouter } from 'expo-router';
import { Bell, Check, KeyRound, Palette } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Banner, Button, Card, ListRow, PageHeader, Screen, SectionTitle, TextField, Txt, useToast } from '@/components/ui';
import { ROLE_LABEL } from '@/features/admin/api';
import { DoNotDisturbControl } from '@/features/availability/availability';
import { useUpdateProfile } from '@/features/profile/api';
import { ProfilePhoto } from '@/features/profile/ProfilePhoto';
import { errorMessage } from '@/lib/errors';
import type { OrgRole } from '@/lib/permissions';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

export default function Profile() {
  const account = useAccount();
  const router = useRouter();
  const update = useUpdateProfile(account.userId);
  const [name, setName] = useState(account.profile?.display_name ?? '');
  const [status, setStatus] = useState<{ tone: 'success' | 'danger'; msg: string } | null>(null);
  const dirty = name.trim() !== (account.profile?.display_name ?? '');
  const role = account.membership?.role as OrgRole | undefined;
  const { can } = useAuth();
  const { colors } = useTheme();
  const toast = useToast();
  // Plain-language summary of what this person's permissions allow (derived, never stored).
  const abilities = [
    account.nav.includes('chats') && (can('chat.send') ? 'Read and send messages in your chats' : 'Read messages in your chats'),
    account.nav.includes('tasks') && (can('tasks.create') ? 'See and create tasks' : 'See tasks'),
    can('tasks.assign') && 'Give tasks to other people',
    account.nav.includes('calendar') && 'Use the calendar',
    can('approvals.decide') && 'Approve work or send it back',
    can('admin.members.invite') && 'Invite new people',
    can('admin.permissions.manage') && 'Decide what other people can use',
  ].filter((x): x is string => !!x);

  return (
    <Screen maxWidth={640} header={<PageHeader title="My account" back />}>
      <Card style={{ gap: space.lg }}>
        <ProfilePhoto />
        <View style={{ alignItems: 'center' }}>
          <Txt variant="title" numberOfLines={1}>
            {account.profile?.display_name || 'No name set'}
          </Txt>
          <Txt variant="bodySmall" tone="subtle" numberOfLines={1}>
            {account.email}
          </Txt>
        </View>
        {status ? <Banner tone={status.tone} message={status.msg} /> : null}
        <TextField label="Display name" value={name} onChangeText={setName} maxLength={80} autoComplete="name" />
        <Button
          label="Save name"
          variant="secondary"
          disabled={!dirty || !name.trim()}
          loading={update.isPending}
          style={{ alignSelf: 'flex-start' }}
          onPress={async () => {
            setStatus(null);
            try {
              await update.mutateAsync({ display_name: name.trim() });
              toast('Name saved');
            } catch (e) {
              setStatus({ tone: 'danger', msg: errorMessage(e) });
            }
          }}
        />
      </Card>

      <Card list>
        <ListRow
          icon={Palette}
          title="Look"
          subtitle="Colors, light or dark"
          onPress={() => router.push({ pathname: '/profile/preferences', params: { section: 'look' } })}
          chevron
        />
        <ListRow
          icon={Bell}
          title="Notifications"
          subtitle="What you're told about"
          onPress={() => router.push({ pathname: '/profile/preferences', params: { section: 'notifications' } })}
          chevron
        />
        <ListRow
          icon={KeyRound}
          title="Security"
          subtitle="App lock PIN and biometrics, password, sign out"
          onPress={() => router.push('/profile/security')}
          chevron
        />
      </Card>

      <DoNotDisturbControl />

      <View>
        <SectionTitle title="What you can do" />
        <Card>
          <Txt variant="bodySmall" tone="subtle">
            {account.isPlatformOwner
              ? 'You own this workspace. Manage people and access in Administration.'
              : role === 'super_admin'
                ? 'You administer this workspace. Manage people and access in Administration.'
                : 'Your administrator decides what you can use. Ask them if you need more.'}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {account.isPlatformOwner ? <Badge label="Workspace owner" tone="primary" /> : null}
            {role ? <Badge label={ROLE_LABEL[role]} tone={role === 'super_admin' ? 'primary' : 'info'} /> : null}
          </View>
          <View style={{ gap: 6 }}>
            {abilities.length ? (
              abilities.map((t) => (
                <View key={t} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                  <Check size={14} color={colors.success} />
                  <Txt variant="bodySmall">{t}</Txt>
                </View>
              ))
            ) : (
              <Txt variant="bodySmall">Home, notifications and your own profile.</Txt>
            )}
          </View>
          {account.membership?.job_title ? <Txt>Job title: {account.membership.job_title}</Txt> : null}
          <Txt>Departments: {account.departments.length ? account.departments.join(', ') : 'None'}</Txt>
          <Txt>Workspace: {account.orgName ?? '—'}</Txt>
        </Card>
      </View>
    </Screen>
  );
}

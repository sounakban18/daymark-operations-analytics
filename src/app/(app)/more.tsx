import { useRouter } from 'expo-router';
import { LogOut, ShieldCheck, Stamp } from 'lucide-react-native';
import { useState } from 'react';

import { TopActions } from '@/components/AppShell';
import { Avatar, Button, Card, ListRow, PageHeader, Screen } from '@/components/ui';
import { useReviewQueue } from '@/features/approvals/api';
import { SignOutConfirm } from '@/features/auth/SignOutConfirm';
import { useAccount } from '@/providers/AuthProvider';

/** Mobile overflow menu: everything that isn't a bottom tab. */
export default function More() {
  const account = useAccount();
  const [signingOut, setSigningOut] = useState(false);
  const router = useRouter();
  const nav = account.nav;
  const reviews = useReviewQueue(account.userId, nav.includes('approvals'));
  const waiting = reviews.data?.length ?? 0;
  const name = account.profile?.display_name || account.email;
  return (
    <Screen header={<PageHeader title="More" actions={<TopActions />} />}>
      <Card list>
        {nav.includes('approvals') ? (
          <ListRow
            icon={Stamp}
            title="Approvals"
            subtitle={waiting ? `${waiting} waiting for your approval` : 'Nothing waiting for you'}
            emphasize={waiting > 0}
            onPress={() => router.push('/approvals')}
            chevron
          />
        ) : null}
        {nav.includes('admin') ? (
          <ListRow
            icon={ShieldCheck}
            title="Administration"
            subtitle="People, departments and chats"
            onPress={() => router.push('/admin')}
            chevron
          />
        ) : null}
      </Card>
      <Card list>
        <ListRow
          leading={<Avatar name={name} path={account.profile?.avatar_path} size={36} />}
          title="My account"
          subtitle="Profile, look, notifications, security"
          onPress={() => router.push('/profile')}
          chevron
        />
      </Card>
      <Button label="Sign out" icon={LogOut} variant="destructive" onPress={() => setSigningOut(true)} />
      <SignOutConfirm visible={signingOut} onClose={() => setSigningOut(false)} />
    </Screen>
  );
}

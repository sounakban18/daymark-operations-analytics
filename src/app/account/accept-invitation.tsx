import { useQueryClient } from '@tanstack/react-query';
import { Link, useRouter } from 'expo-router';

import { Banner, LoadingState, Txt } from '@/components/ui';
import { AuthCard, useSessionFromLink } from '@/features/auth/AuthCard';
import { SetPasswordForm } from '@/features/auth/SetPasswordForm';
import { unwrap } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

export default function AcceptInvitation() {
  const router = useRouter();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { session, account, accountLoading } = useAuth();
  const linkError = useSessionFromLink();

  if (!session) {
    return (
      <AuthCard title="Invitation not valid">
        <Banner message={linkError ?? 'This invitation link is invalid or has expired. Ask your administrator to send a new invitation.'} />
        <Txt variant="bodySmall" tone="muted" style={{ textAlign: 'center' }}>
          Already opened this link once? Your account exists: use Forgot password with this email to set your password.
        </Txt>
        <Link href="/forgot-password" style={{ alignSelf: 'center', padding: 8 }}>
          <Txt variant="label" style={{ color: colors.primary }}>
            Reset my password
          </Txt>
        </Link>
      </AuthCard>
    );
  }
  if (accountLoading) return <LoadingState />;

  return (
    <AuthCard
      title="Welcome to Daymark"
      subtitle={`${account?.orgName ? `You've been invited to ${account.orgName}. ` : ''}Choose your name and password. After this, you'll create a PIN to unlock Daymark.`}
    >
      <SetPasswordForm
        submitLabel="Finish setup"
        nameField={{ initial: account?.profile?.display_name ?? '' }}
        onSubmit={async (password, displayName) => {
          const client = supabase!;
          const { error } = await client.auth.updateUser({ password });
          if (error) throw error;
          unwrap(await client.from('profiles').update({ display_name: displayName }).eq('id', session.user.id));
          unwrap(await client.rpc('accept_invitation'));
          await qc.invalidateQueries({ queryKey: ['account'] });
          router.replace('/home');
        }}
      />
    </AuthCard>
  );
}

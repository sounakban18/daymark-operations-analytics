import { Link, useRouter } from 'expo-router';

import { Banner, Txt } from '@/components/ui';
import { AuthCard, useSessionFromLink } from '@/features/auth/AuthCard';
import { changePassword } from '@/features/auth/ChangePasswordRequired';
import { SetPasswordForm } from '@/features/auth/SetPasswordForm';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

export default function ResetPassword() {
  const { colors } = useTheme();
  const router = useRouter();
  const { session, clearRecovery } = useAuth();
  const linkError = useSessionFromLink();

  if (!session) {
    return (
      <AuthCard title="Reset link not valid">
        <Banner message={linkError ?? 'This password reset link is invalid or has expired. Request a new one.'} />
        <Link href="/forgot-password" style={{ alignSelf: 'center', padding: 8 }}>
          <Txt variant="label" style={{ color: colors.primary }}>
            Request a new link
          </Txt>
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Choose a new password">
      <SetPasswordForm
        submitLabel="Update password"
        onSubmit={async (password) => {
          await changePassword(password);
          clearRecovery();
          router.replace('/home');
        }}
      />
    </AuthCard>
  );
}

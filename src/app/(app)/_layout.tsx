import { Redirect, Stack, type ErrorBoundaryProps } from 'expo-router';
import { Clock, UserX } from 'lucide-react-native';
import { View } from 'react-native';

import { AppShell } from '@/components/AppShell';
import { LogoMark } from '@/components/Logo';
import { AppLockGate } from '@/features/applock/AppLock';
import { ChangePasswordRequired } from '@/features/auth/ChangePasswordRequired';
import { Banner, Button, EmptyState, ErrorState, LoadingState, Screen } from '@/components/ui';
import { useReducedMotion } from '@/lib/a11y';
import { useAuth } from '@/providers/AuthProvider';
import { nativeOnly } from '@/components/ui/Backdrop';
import { useTheme } from '@/theme/ThemeProvider';

export default function AppLayout() {
  const { account, accountError, accountLoading, refetchAccount, signOut, recovery } = useAuth();
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();

  // Recovery links (e.g. sent from the Supabase dashboard) land on the site root;
  // send the user to choose a new password before anything else.
  if (recovery) return <Redirect href="/account/reset-password" />;
  if (accountLoading) return <LoadingState label="Loading your workspace" />;
  if (accountError || !account) {
    return (
      <Screen>
        <ErrorState error={accountError} onRetry={refetchAccount} title="Couldn't load your account" />
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </Screen>
    );
  }

  const status = account.membership?.status;
  if (status !== 'active') {
    const deactivated = status === 'deactivated';
    return (
      <Screen maxWidth={520}>
        <View style={{ alignItems: 'center', paddingTop: 48 }}>
          <LogoMark size={48} />
        </View>
        <EmptyState
          icon={deactivated ? UserX : Clock}
          title={deactivated ? 'Your access has been deactivated' : 'Waiting for activation'}
          body={
            deactivated
              ? 'An administrator has deactivated your Daymark account. Contact your administrator if you think this is a mistake.'
              : 'Your account exists but an administrator has not activated it yet. You will get access as soon as they do.'
          }
        />
        {!deactivated ? <Button label="Check again" variant="secondary" onPress={refetchAccount} /> : null}
        <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
      </Screen>
    );
  }

  if (account.mustChangePassword) return <ChangePasswordRequired />;

  return (
    <AppLockGate account={account}>
      <AppShell>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: nativeOnly(colors.background) },
            animation: reduceMotion ? 'none' : 'default',
          }}
        />
      </AppShell>
    </AppLockGate>
  );
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  console.error('[daymark] screen crashed', error);
  return (
    <Screen>
      <ErrorState error={error} onRetry={retry} title="This screen hit a problem" />
      {/* Development only: show the real cause instead of a generic message. */}
      {__DEV__ ? <Banner tone="warning" message={`${error.name}: ${error.message}`} /> : null}
    </Screen>
  );
}

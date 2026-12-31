import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, ConfirmDialog, PageHeader, Screen, SectionTitle, Txt } from '@/components/ui';
import { AppLockSettings } from '@/features/applock/AppLockSettings';
import { changePassword, verifyCurrentPassword } from '@/features/auth/ChangePasswordRequired';
import { SetPasswordForm } from '@/features/auth/SetPasswordForm';
import { forgetThisDevice } from '@/features/notifications/push';
import { supabase } from '@/lib/supabase';
import { SignOutConfirm } from '@/features/auth/SignOutConfirm';
import { useAccount } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

export default function Security() {
  const [signingOut, setSigningOut] = useState(false);
  const account = useAccount();
  const [done, setDone] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const [confirmGlobal, setConfirmGlobal] = useState(false);

  return (
    <Screen maxWidth={640} header={<PageHeader title="Security" back="/profile" />}>
      <AppLockSettings />

      <View>
        <SectionTitle title="Change password" />
        <Card>
          {done ? <Banner tone="success" message="Your password was updated." /> : null}
          <SetPasswordForm
            key={formKey}
            submitLabel="Update password"
            askCurrent
            onSubmit={async (password, _name, current) => {
              setDone(false);
              await verifyCurrentPassword(account.email, current ?? '');
              await changePassword(password);
              setDone(true);
              setFormKey((k) => k + 1); // clear the fields
            }}
          />
          <Txt variant="caption" tone="subtle">
            Forgot your current password? Sign out and use “Forgot password?” on the sign-in screen.
          </Txt>
        </Card>
      </View>

      <View>
        <SectionTitle title="Sign out" />
        <Card>
          <Txt variant="bodySmall" tone="muted">
            Signing out clears Daymark's cached data from this device.
          </Txt>
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            <Button label="Sign out" variant="destructive" onPress={() => setSigningOut(true)} />
            <Button label="Sign out of all devices" variant="ghost" onPress={() => setConfirmGlobal(true)} />
          </View>
        </Card>
      </View>

      <SignOutConfirm visible={signingOut} onClose={() => setSigningOut(false)} />
      <ConfirmDialog
        visible={confirmGlobal}
        title="Sign out everywhere?"
        body="You'll be signed out on every device, including this one."
        confirmLabel="Sign out everywhere"
        destructive
        onClose={() => setConfirmGlobal(false)}
        onConfirm={async () => {
          // While the session still works: nothing more should alert any of your devices.
          await forgetThisDevice();
          await supabase!
            .rpc('unregister_push_subscription')
            .then(({ error }) => error && console.warn('[daymark] push clean-up failed', error.message));
          const { error } = await supabase!.auth.signOut({ scope: 'global' });
          if (error) throw error;
        }}
      />
    </Screen>
  );
}

import { createClient } from '@supabase/supabase-js';
import { useQueryClient } from '@tanstack/react-query';

import { Banner, Button } from '@/components/ui';
import { unwrap, UserFacingError } from '@/lib/errors';
import { clientEndpoint, configError, db } from '@/lib/supabase';
import { useAuth } from '@/providers/AuthProvider';

import { AuthCard } from './AuthCard';
import { SetPasswordForm } from './SetPasswordForm';

/**
 * Checks a password with a throwaway client, so this device's session is left
 * alone. A check in the app, not a server rule: a stolen session could still call
 * updateUser directly unless "Require current password" is turned on in Supabase.
 */
export async function verifyCurrentPassword(email: string, password: string): Promise<void> {
  if (!clientEndpoint) throw new Error(configError ?? 'Supabase not configured');
  const probe = createClient(clientEndpoint.url, clientEndpoint.key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'daymark-password-check' },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) throw /invalid login credentials/i.test(error.message) ? new UserFacingError('Your current password is incorrect.') : error;
  await probe.auth.signOut({ scope: 'local' });
}

/** Updates the password, then asks the server to clear the forced-change flag
 *  (it only clears if the stored password hash actually changed). */
export async function changePassword(password: string): Promise<void> {
  const { error } = await db().auth.updateUser({ password });
  if (error) throw error;
  const cleared = unwrap(await db().rpc('complete_password_change'));
  if (!cleared) throw new Error('Your password was not changed. Choose a different password.');
}

/** Blocks the app until an initial password set by someone else is replaced. */
export function ChangePasswordRequired() {
  const qc = useQueryClient();
  const { signOut } = useAuth();
  return (
    <AuthCard title="Set a new password" subtitle="Your initial password was shared with you, so it must be changed before you continue.">
      <Banner tone="warning" message="Choose a password only you know. You won't be able to use Daymark until it's changed." />
      <SetPasswordForm
        submitLabel="Change password and continue"
        onSubmit={async (password) => {
          await changePassword(password);
          await qc.invalidateQueries({ queryKey: ['account'] });
        }}
      />
      <Button label="Sign out" variant="ghost" onPress={() => void signOut()} />
    </AuthCard>
  );
}

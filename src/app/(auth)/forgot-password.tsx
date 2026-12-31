import { Link } from 'expo-router';
import { useState } from 'react';

import { Banner, Button, TextField, Txt } from '@/components/ui';
import { AuthCard, authRedirect } from '@/features/auth/AuthCard';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import { validateEmail } from '@/lib/validation';
import { useTheme } from '@/theme/ThemeProvider';

export default function ForgotPassword() {
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string>();
  const [formError, setFormError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    const e = validateEmail(email);
    setError(e);
    setFormError(null);
    if (e || pending) return;
    setPending(true);
    const { error: err } = await supabase!.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: authRedirect('/account/reset-password'),
    });
    setPending(false);
    // Same message whether or not the account exists (no account enumeration);
    // only rate-limit/network failures are surfaced.
    if (err && /rate|network|fetch/i.test(err.message)) setFormError(errorMessage(err));
    else setSent(true);
  };

  return (
    <AuthCard title="Reset your password" subtitle="We'll email you a link to choose a new password.">
      {sent ? (
        <Banner
          tone="success"
          message="If an account exists for that email, a reset link is on its way. It expires after a short time, so use it soon. Not there? Check your spam folder."
        />
      ) : (
        <>
          {formError ? <Banner message={formError} /> : null}
          <TextField
            label="Email"
            value={email}
            onChangeText={setEmail}
            error={error}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            onSubmitEditing={submit}
          />
          <Button label="Send reset link" onPress={submit} loading={pending} />
        </>
      )}
      <Link href="/sign-in" style={{ alignSelf: 'center', padding: 8 }}>
        <Txt variant="label" style={{ color: colors.primary }}>
          Back to sign in
        </Txt>
      </Link>
    </AuthCard>
  );
}

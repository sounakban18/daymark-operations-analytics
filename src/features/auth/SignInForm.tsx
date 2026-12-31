import { Link } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';
import { useRef, useState, type ComponentRef } from 'react';
import { View, type TextInput } from 'react-native';

import { Banner, Button, IconButton, TextField, Txt } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { hasErrors, validateSignIn, type Errors } from '@/lib/validation';
import { useTheme } from '@/theme/ThemeProvider';

export function SignInForm({ onSubmit }: { onSubmit: (email: string, password: string) => Promise<void> }) {
  const { colors } = useTheme();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Errors<'email' | 'password'>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  const submit = async () => {
    if (pending) return;
    const e = validateSignIn(email, password);
    setErrors(e);
    setFormError(null);
    if (hasErrors(e)) return;
    setPending(true);
    try {
      await onSubmit(email.trim(), password);
    } catch (err) {
      // Values stay in the form; only the error changes.
      setFormError(errorMessage(err, 'Sign in failed. Please try again.'));
    } finally {
      setPending(false);
    }
  };

  return (
    <View style={{ gap: 16 }}>
      {formError ? <Banner message={formError} /> : null}
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        error={errors.email}
        autoCapitalize="none"
        autoComplete="email"
        keyboardType="email-address"
        textContentType="username"
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
        placeholder="name@company.com"
      />
      <View>
        <TextField
          ref={passwordRef}
          label="Password"
          value={password}
          onChangeText={setPassword}
          error={errors.password}
          secureTextEntry={!show}
          autoComplete="current-password"
          textContentType="password"
          returnKeyType="go"
          onSubmitEditing={submit}
          style={{ paddingRight: 48 }}
        />
        <View style={{ position: 'absolute', right: 0, top: 24 }}>
          <IconButton icon={show ? EyeOff : Eye} label={show ? 'Hide password' : 'Show password'} onPress={() => setShow((s) => !s)} />
        </View>
      </View>
      <Button label="Sign in" onPress={submit} loading={pending} />
      <Link href="/forgot-password" style={{ alignSelf: 'center', padding: 8 }}>
        <Txt variant="label" style={{ color: colors.primary }}>
          Forgot password?
        </Txt>
      </Link>
    </View>
  );
}

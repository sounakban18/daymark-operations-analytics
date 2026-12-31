import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, TextField } from '@/components/ui';
import { errorMessage } from '@/lib/errors';
import { hasErrors, PASSWORD_MIN, validateNewPassword, type Errors } from '@/lib/validation';

type Props = {
  submitLabel: string;
  nameField?: { initial: string };
  /** Asks for the current password too (changing it while signed in). */
  askCurrent?: boolean;
  onSubmit: (password: string, displayName?: string, currentPassword?: string) => Promise<void>;
};

export function SetPasswordForm({ submitLabel, nameField, askCurrent, onSubmit }: Props) {
  const [name, setName] = useState(nameField?.initial ?? '');
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [errors, setErrors] = useState<Errors<'password' | 'confirm' | 'name' | 'current'>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    if (pending) return;
    const e: Errors<'password' | 'confirm' | 'name' | 'current'> = validateNewPassword(password, confirm);
    if (nameField && !name.trim()) e.name = 'Enter your name.';
    if (askCurrent && !current) e.current = 'Enter your current password.';
    setErrors(e);
    setFormError(null);
    if (hasErrors(e)) return;
    setPending(true);
    try {
      await onSubmit(password, nameField ? name.trim() : undefined, askCurrent ? current : undefined);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setPending(false);
    }
  };

  return (
    <View style={{ gap: 16 }}>
      {formError ? <Banner message={formError} /> : null}
      {nameField ? (
        <TextField label="Your name" value={name} onChangeText={setName} error={errors.name} autoComplete="name" maxLength={80} />
      ) : null}
      {askCurrent ? (
        <TextField
          label="Current password"
          value={current}
          onChangeText={setCurrent}
          error={errors.current}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
        />
      ) : null}
      <TextField
        label="New password"
        value={password}
        onChangeText={setPassword}
        error={errors.password}
        hint={`At least ${PASSWORD_MIN} characters.`}
        secureTextEntry
        autoComplete="new-password"
        textContentType="newPassword"
      />
      <TextField
        label="Confirm password"
        value={confirm}
        onChangeText={setConfirm}
        error={errors.confirm}
        secureTextEntry
        autoComplete="new-password"
        onSubmitEditing={submit}
      />
      <Button label={submitLabel} onPress={submit} loading={pending} />
    </View>
  );
}

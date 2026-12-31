import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { SetPasswordForm } from '@/features/auth/SetPasswordForm';
import { SignInForm } from '@/features/auth/SignInForm';
import { describeNotification, type NotificationItem } from '@/features/notifications/api';
import { ThemeProvider } from '@/theme/ThemeProvider';

jest.mock('expo-router', () => ({ Link: ({ children }: { children: React.ReactNode }) => children }));

const renderForm = (onSubmit: (e: string, p: string) => Promise<void>) =>
  render(
    <ThemeProvider>
      <SignInForm onSubmit={onSubmit} />
    </ThemeProvider>,
  );

describe('SignInForm', () => {
  it('shows validation errors and does not submit empty input', async () => {
    const onSubmit = jest.fn();
    await renderForm(onSubmit);
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Enter your email address.')).toBeTruthy();
    expect(screen.getByText('Enter your password.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits trimmed email and shows a friendly error on failure, keeping values', async () => {
    const onSubmit = jest.fn().mockRejectedValue({ name: 'AuthApiError', message: 'Invalid login credentials' });
    await renderForm(onSubmit);
    await fireEvent.changeText(screen.getByLabelText('Email'), '  ana@example.test ');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'hunter22');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('ana@example.test', 'hunter22'));
    expect(await screen.findByText('Email or password is incorrect.')).toBeTruthy();
    expect(screen.getByLabelText('Email').props.value).toBe('  ana@example.test ');
  });

  it('has no role selector', async () => {
    await renderForm(jest.fn());
    expect(screen.queryByText(/role|persona/i)).toBeNull();
  });
});

describe('SetPasswordForm', () => {
  const renderSet = (props: Partial<React.ComponentProps<typeof SetPasswordForm>>, onSubmit: jest.Mock) =>
    render(
      <ThemeProvider>
        <SetPasswordForm submitLabel="Update password" onSubmit={onSubmit} {...props} />
      </ThemeProvider>,
    );
  const fillNew = async () => {
    await fireEvent.changeText(screen.getByLabelText('New password'), 'a-new-password');
    await fireEvent.changeText(screen.getByLabelText('Confirm password'), 'a-new-password');
  };

  it('needs the current password when changing it while signed in', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    await renderSet({ askCurrent: true }, onSubmit);
    await fillNew();
    await fireEvent.press(screen.getByRole('button', { name: 'Update password' }));
    expect(await screen.findByText('Enter your current password.')).toBeTruthy();
    expect(onSubmit).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Current password'), 'the-old-one');
    await fireEvent.press(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('a-new-password', undefined, 'the-old-one'));
  });

  it('does not ask for it in recovery and invitation flows', async () => {
    const onSubmit = jest.fn().mockResolvedValue(undefined);
    await renderSet({}, onSubmit);
    expect(screen.queryByLabelText('Current password')).toBeNull();
    await fillNew();
    await fireEvent.press(screen.getByRole('button', { name: 'Update password' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith('a-new-password', undefined, undefined));
  });
});

describe('notification text never leaks inaccessible items', () => {
  const base: NotificationItem = {
    id: 'n1',
    type: 'assignment',
    read_at: null,
    created_at: new Date().toISOString(),
    task_id: 't1',
    group_id: null,
    message_id: null,
    actor: { display_name: 'Marcus', avatar_path: null },
    task: { title: 'Prepare batch' },
    grp: null,
    message: null,
  };
  it('describes accessible items', () => {
    expect(describeNotification(base)).toEqual({ title: 'Marcus assigned you a task', body: 'Prepare batch' });
  });
  it('is neutral when the task embed is hidden by RLS', () => {
    const d = describeNotification({ ...base, task: null });
    expect(d.title).toMatch(/no longer have access/);
    expect(d.body).toBeUndefined();
  });
  it('is neutral when a mention’s group is hidden by RLS', () => {
    const d = describeNotification({
      ...base,
      type: 'mention',
      task_id: null,
      task: null,
      group_id: 'g',
      grp: null,
      message: { body: 'secret' },
    });
    expect(d.title).toMatch(/no longer have access/);
    expect(JSON.stringify(d)).not.toMatch(/secret/);
  });
});

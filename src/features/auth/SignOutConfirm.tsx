import { ConfirmDialog } from '@/components/ui';
import { useAuth } from '@/providers/AuthProvider';

/** Signing out is one tap from several places and costs a password to undo, so it asks first. */
export function SignOutConfirm({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { signOut } = useAuth();
  return (
    <ConfirmDialog
      visible={visible}
      title="Sign out?"
      body="You'll need your password to sign back in. Daymark's saved data is cleared from this device."
      confirmLabel="Sign out"
      destructive
      onClose={onClose}
      onConfirm={signOut}
    />
  );
}

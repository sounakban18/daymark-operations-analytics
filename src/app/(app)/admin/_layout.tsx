import { Stack } from 'expo-router';

import { NoAccess } from '@/components/Guard';
import { useAccount } from '@/providers/AuthProvider';
import { nativeOnly } from '@/components/ui/Backdrop';
import { useTheme } from '@/theme/ThemeProvider';

export default function AdminLayout() {
  const account = useAccount();
  const { colors } = useTheme();
  // Whole section hidden without an admin permission (RLS guards the data anyway).
  if (!account.nav.includes('admin')) return <NoAccess what="page" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: nativeOnly(colors.background) } }} />;
}

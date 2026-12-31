import { Slot, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { NoAccess } from '@/components/Guard';
import { Canvas, useLayout } from '@/components/ui';
import { ChatList } from '@/features/chat/ChatList';
import { nativeOnly } from '@/components/ui/Backdrop';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

/** Wide screens: list + conversation side by side. Phones: one screen at a time. */
export default function ChatsLayout() {
  const { can } = useAuth();
  const { width } = useLayout();
  const { colors } = useTheme();
  if (!can('chat.read')) return <NoAccess what="page" />;
  if (width >= 1024) {
    return (
      <Canvas style={{ flexDirection: 'row' }}>
        <View
          style={{
            width: 360,
            borderRightWidth: StyleSheet.hairlineWidth,
            borderRightColor: colors.glassBorder,
            backgroundColor: colors.card,
          }}
        >
          <ChatList pane />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Slot />
        </View>
      </Canvas>
    );
  }
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: nativeOnly(colors.background) } }} />;
}

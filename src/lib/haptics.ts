import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// Light, Apple-style taps on phones: selection changes (tabs, segmented
// controls, switches) and confirmations. Web has no haptics; failures (no
// native module, e.g. Expo Go) are ignored, since a missing tap never matters.
const native = Platform.OS === 'ios' || Platform.OS === 'android';

export function tapSelection() {
  if (native) Haptics.selectionAsync().catch(() => undefined);
}

export function tapImpact() {
  if (native) Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => undefined);
}

export function tapSuccess() {
  if (native) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
}

export function tapError() {
  if (native) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => undefined);
}

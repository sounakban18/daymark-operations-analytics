import { AlertCircle, Download, FileText } from 'lucide-react-native';
import { ActivityIndicator, Image, Linking, Platform, StyleSheet, View } from 'react-native';

import { Pressy, Txt } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { formatBytes, isImageType, typeLabel, useAttachmentUrl } from './attachments';

type Props = { path: string; name: string | null; type: string | null; size: number | null; mine: boolean; pending?: boolean };

/** Image preview or file chip. Opens a short-lived signed link (only issued to people who can read the chat). */
export function MessageAttachment({ path, name, type, size, mine, pending }: Props) {
  const { colors } = useTheme();
  const url = useAttachmentUrl(pending ? null : path);
  const fg = mine ? colors.onSelected : colors.text;
  const label = name ?? 'Attachment';
  const open = () => {
    if (!url.data) return;
    if (Platform.OS === 'web') window.open(url.data, '_blank', 'noopener,noreferrer');
    else void Linking.openURL(url.data);
  };

  if (isImageType(type) && url.data) {
    return (
      <Pressy onPress={open} accessibilityRole="link" accessibilityLabel={`Open image ${label}`} focusRadius={radius.control}>
        <Image source={{ uri: url.data }} style={styles.image} resizeMode="cover" accessibilityIgnoresInvertColors />
      </Pressy>
    );
  }
  return (
    <Pressy
      onPress={open}
      disabled={!url.data}
      accessibilityRole="link"
      accessibilityLabel={`Open ${typeLabel(type)} ${label}`}
      focusRadius={radius.control}
      style={({ hovered }) => [styles.chip, { borderColor: mine ? colors.onSelected : colors.borderSubtle, opacity: hovered ? 0.85 : 1 }]}
    >
      <FileText size={20} color={fg} />
      <View style={{ flexShrink: 1, minWidth: 0 }}>
        <Txt variant="label" numberOfLines={1} style={{ color: fg }}>
          {label}
        </Txt>
        <Txt variant="caption" numberOfLines={1} style={{ color: fg, opacity: 0.75 }}>
          {[typeLabel(type), formatBytes(size)].filter(Boolean).join(' · ')}
        </Txt>
      </View>
      {pending || url.isLoading ? (
        <ActivityIndicator size="small" color={fg} />
      ) : url.error ? (
        <AlertCircle size={16} color={fg} accessibilityLabel="Couldn't load this file" />
      ) : (
        <Download size={16} color={fg} />
      )}
    </Pressy>
  );
}

const styles = StyleSheet.create({
  image: { width: 220, maxWidth: '100%', aspectRatio: 220 / 160, borderRadius: radius.control },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.control,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    maxWidth: 280,
  },
});

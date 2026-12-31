import type { LucideIcon } from 'lucide-react-native';
import { ActivityIndicator, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space } from '@/theme/tokens';

import { Pressy } from './Pressy';
import { Txt } from './Text';

// Apple button styles: filled (prominent), gray (bordered), plain (text in tint),
// destructive (tinted red) and ink (black on light, white on dark).
type Variant = 'primary' | 'secondary' | 'ghost' | 'destructive' | 'ink';

type ButtonProps = {
  label: string;
  onPress: () => void;
  variant?: Variant;
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  size?: 'md' | 'sm';
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
};

const LABEL_SIZE = Platform.OS === 'ios' ? 17 : 16;

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon: Icon,
  loading,
  disabled,
  size = 'md',
  style,
  accessibilityHint,
}: ButtonProps) {
  const { colors } = useTheme();
  const inactive = disabled || loading;
  const p = {
    primary: { bg: colors.primary, hover: colors.primaryHover, fg: colors.onPrimary },
    secondary: { bg: colors.primarySurface, hover: colors.surfaceRaised, fg: colors.primary },
    ghost: { bg: 'transparent', hover: colors.surfaceMuted, fg: colors.primary },
    destructive: { bg: colors.dangerSurface, hover: colors.surfaceRaised, fg: colors.danger },
    ink: { bg: colors.text, hover: colors.textMuted, fg: colors.surface },
  }[variant];
  const sm = size === 'sm';
  return (
    <Pressy
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      focusRadius={radius.pill}
      style={({ pressed, hovered }) => [
        styles.base,
        sm && styles.sm,
        variant !== 'ghost' && {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.glassBorder,
          borderTopColor: colors.glassHighlight,
        },
        { backgroundColor: hovered ? p.hover : p.bg },
        pressed && { opacity: 0.8 },
        inactive && { opacity: 0.4 },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={p.fg} />
      ) : Icon ? (
        <Icon size={sm ? 16 : 19} color={p.fg} strokeWidth={2.2} />
      ) : null}
      <Txt
        variant="label"
        style={{ flexShrink: 1, textAlign: 'center', color: p.fg, fontSize: sm ? 15 : LABEL_SIZE, lineHeight: sm ? 20 : 22 }}
        numberOfLines={2}
      >
        {label}
      </Txt>
    </Pressy>
  );
}

type IconButtonProps = {
  icon: LucideIcon;
  label: string; // required: screen-reader name
  onPress: () => void;
  disabled?: boolean;
  badge?: number;
  /** The label already says what the count means (the default reads "N unread"). */
  badgeInLabel?: boolean;
  tone?: 'default' | 'primary';
  /** plain = bare icon; surface = iOS 26 circle button (bars, headers); ink/primary = filled circle. */
  variant?: 'plain' | 'surface' | 'ink' | 'primary';
};

export function IconButton({
  icon: Icon,
  label,
  onPress,
  disabled,
  badge,
  badgeInLabel,
  tone = 'default',
  variant = 'plain',
}: IconButtonProps) {
  const { colors } = useTheme();
  const tint = tone === 'primary' ? colors.primary : undefined;
  const v = {
    plain: { bg: 'transparent', hover: colors.surfaceMuted, fg: tint ?? colors.textMuted },
    surface: { bg: colors.card, hover: colors.surfaceSubtle, fg: tint ?? colors.text },
    ink: { bg: colors.text, hover: colors.textMuted, fg: colors.surface },
    primary: { bg: colors.primary, hover: colors.primaryHover, fg: colors.onPrimary },
  }[variant];
  return (
    <Pressy
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={badge && !badgeInLabel ? `${label}, ${badge} unread` : label}
      focusRadius={radius.pill}
      style={({ hovered, pressed }) => [
        styles.icon,
        { backgroundColor: hovered ? v.hover : v.bg },
        variant === 'surface' && {
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.glassBorder,
          borderTopColor: colors.glassHighlight,
          boxShadow: Platform.OS === 'android' ? undefined : `0 2px 6px ${colors.shadow}`,
        },
        pressed && { opacity: 0.75 },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Icon size={21} color={v.fg} strokeWidth={1.9} />
      {badge ? (
        <View style={[styles.badge, { backgroundColor: colors.primary, borderColor: colors.background }]}>
          <Txt variant="caption" numeric style={{ color: colors.onPrimary, fontSize: 11, lineHeight: 13, fontWeight: '600' }}>
            {badge > 99 ? '99+' : badge}
          </Txt>
        </View>
      ) : null}
    </Pressy>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 50,
    maxWidth: '100%',
    flexShrink: 1,
    paddingVertical: space.sm,
    paddingHorizontal: space.xl,
    borderRadius: radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    ...curve,
  },
  sm: { minHeight: 44, paddingHorizontal: space.md + 2 },
  icon: { width: 44, height: 44, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    top: 2,
    right: 0,
    minWidth: 19,
    height: 19,
    paddingHorizontal: 5,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

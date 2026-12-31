import type { LucideIcon } from 'lucide-react-native';
import { AlertCircle, AlertTriangle, CheckCircle2, Inbox, Info } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, StyleSheet, View } from 'react-native';

import { avatarUrl } from '@/lib/avatars';
import { errorMessage } from '@/lib/errors';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space, type Palette } from '@/theme/tokens';

import { Button } from './Button';
import { Txt } from './Text';

export type BadgeTone = 'neutral' | 'primary' | 'info' | 'success' | 'warning' | 'danger';

function toneColors(c: Palette, tone: BadgeTone) {
  return {
    neutral: { bg: c.surfaceMuted, fg: c.textMuted },
    primary: { bg: c.primarySurface, fg: c.primary },
    info: { bg: c.secondarySurface, fg: c.secondary },
    success: { bg: c.successSurface, fg: c.success },
    warning: { bg: c.warningSurface, fg: c.warning },
    danger: { bg: c.dangerSurface, fg: c.danger },
  }[tone];
}

/** Status capsule. Always carries text, so color is never the only signal. */
export function Badge({ label, tone = 'neutral', icon: Icon }: { label: string; tone?: BadgeTone; icon?: LucideIcon }) {
  const { colors, theme } = useTheme();
  const c = toneColors(colors, tone);
  // Theme decides the chip style: tinted fill, or outlined (Graphite). Text always present.
  const outline = theme.badge === 'outline';
  return (
    <View
      style={[
        styles.badge,
        outline
          ? { backgroundColor: 'transparent', borderColor: tone === 'neutral' ? colors.border : c.fg, borderWidth: 1, paddingVertical: 1 }
          : { backgroundColor: c.bg },
      ]}
    >
      {Icon ? <Icon size={12} color={c.fg} strokeWidth={2.4} /> : null}
      <Txt variant="caption" style={{ color: c.fg, fontWeight: '600' }} numberOfLines={1}>
        {label}
      </Txt>
    </View>
  );
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

/** Contacts-style avatar: the uploaded photo, otherwise white initials on a gray monogram.
 *  Photos come only from our own Storage bucket (see lib/avatars.ts). */
export function Avatar({ name, path, size = 32, label }: { name: string; path?: string | null; size?: number; label?: string }) {
  const { colors, scheme } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const uri = avatarUrl(path);
  const showPhoto = !!uri && failed !== uri;
  const a11y = label
    ? { accessible: true, accessibilityRole: 'image' as const, accessibilityLabel: label }
    : { accessible: false, importantForAccessibility: 'no' as const };
  return (
    <View
      {...a11y}
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        overflow: 'hidden',
        backgroundColor: colors.monogram,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {showPhoto ? (
        <Image source={{ uri }} style={{ width: size, height: size }} resizeMode="cover" onError={() => setFailed(uri)} />
      ) : (
        <Txt
          variant="label"
          style={{
            color: scheme === 'dark' ? colors.text : colors.surface,
            fontSize: Math.max(10, size * 0.4),
            lineHeight: Math.max(12, size * 0.48),
            fontWeight: '600',
            letterSpacing: 0.3,
          }}
        >
          {initials(name)}
        </Txt>
      )}
    </View>
  );
}

/** Apple's "content unavailable" layout: large thin symbol, bold title, gray description. */
export function EmptyState({
  icon: Icon = Inbox,
  title,
  body,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  body?: string;
  action?: { label: string; onPress: () => void };
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.center} accessibilityRole="summary">
      <Icon size={44} color={colors.textSubtle} strokeWidth={1.4} />
      <Txt variant="title" style={styles.centerTitle}>
        {title}
      </Txt>
      {body ? (
        <Txt variant="bodySmall" tone="subtle" style={styles.centerBody}>
          {body}
        </Txt>
      ) : null}
      {action ? (
        <Button label={action.label} onPress={action.onPress} variant="secondary" size="sm" style={{ marginTop: space.sm }} />
      ) : null}
    </View>
  );
}

/** Skeleton rows with a soft pulse (one native-driver loop) in place of a spinner. */
export function LoadingState({ label = 'Loading', rows = 3 }: { label?: string; rows?: number }) {
  const { colors, reduceMotion } = useTheme();
  const [pulse] = useState(() => new Animated.Value(0.5));
  useEffect(() => {
    if (reduceMotion) return;
    const half = (toValue: number) =>
      Animated.timing(pulse, { toValue, duration: 750, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([half(1), half(0.5)]));
    loop.start();
    return () => loop.stop();
  }, [pulse, reduceMotion]);
  return (
    <Animated.View accessibilityRole="progressbar" accessibilityLabel={label} style={[styles.skeleton, { opacity: pulse }]}>
      {Array.from({ length: rows }, (_, i) => (
        <View key={i} style={styles.skelRow}>
          <View style={[styles.skelDot, { backgroundColor: colors.fill }]} />
          <View style={{ flex: 1, gap: space.sm }}>
            <View style={[styles.skelLine, { width: `${72 - i * 14}%`, backgroundColor: colors.fill }]} />
            <View style={[styles.skelLine, styles.skelLineSm, { width: `${44 + i * 10}%`, backgroundColor: colors.fill }]} />
          </View>
        </View>
      ))}
    </Animated.View>
  );
}

export function ErrorState({ error, onRetry, title = "Couldn't load this" }: { error: unknown; onRetry?: () => void; title?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.center} accessibilityRole="alert">
      <AlertTriangle size={40} color={colors.warning} strokeWidth={1.6} />
      <Txt variant="title" style={styles.centerTitle}>
        {title}
      </Txt>
      <Txt variant="bodySmall" tone="subtle" style={styles.centerBody}>
        {errorMessage(error)}
      </Txt>
      {onRetry ? <Button label="Try again" onPress={onRetry} variant="secondary" size="sm" style={{ marginTop: space.sm }} /> : null}
    </View>
  );
}

const BANNER_ICONS = { danger: AlertCircle, warning: AlertTriangle, success: CheckCircle2, info: Info } as const;

/** Inline banner for form/server errors and notices. */
export function Banner({ tone = 'danger', message }: { tone?: 'danger' | 'warning' | 'success' | 'info'; message: string }) {
  const { colors } = useTheme();
  const c = toneColors(colors, tone);
  const Icon = BANNER_ICONS[tone];
  return (
    <View style={[styles.banner, { backgroundColor: c.bg }]} accessibilityRole="alert" accessibilityLiveRegion="polite">
      <Icon size={18} color={c.fg} strokeWidth={2.2} style={{ marginTop: 1 }} />
      <Txt variant="bodySmall" style={{ color: c.fg, flex: 1 }}>
        {message}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: radius.pill,
    alignSelf: 'flex-start',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingVertical: space.xxl + space.sm,
    paddingHorizontal: space.lg,
  },
  centerTitle: { fontSize: 20, lineHeight: 25, textAlign: 'center', marginTop: space.xs },
  centerBody: { textAlign: 'center', maxWidth: 360 },
  skeleton: { gap: space.lg, paddingVertical: space.lg },
  skelRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  skelDot: { width: 40, height: 40, borderRadius: 20 },
  skelLine: { height: 13, borderRadius: 7 },
  skelLineSm: { height: 10, borderRadius: 5 },
  banner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.sm,
    borderRadius: radius.control + 2,
    paddingHorizontal: space.md + 2,
    paddingVertical: space.md,
    ...curve,
  },
});

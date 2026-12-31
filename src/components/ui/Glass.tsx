import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { glassBlur } from '@/theme/tokens';

// Where the glass comes from, cheapest first:
// - iOS 26+: Apple's own Liquid Glass (expo-glass-effect), drawn by the system.
// - Web: CSS backdrop blur, only where supported and the device isn't low-end
//   (≤4 GB memory or ≤4 cores), since blur is the most expensive thing we draw.
// - Everything else (Android, older iOS, low-end, "reduce transparency"):
//   an opaque surface. Same layout, no GPU cost.
const nativeGlass = (() => {
  try {
    return Platform.OS === 'ios' && isGlassEffectAPIAvailable() && isLiquidGlassAvailable();
  } catch {
    return false; // native module missing (tests, Expo Go without it)
  }
})();

const webBlur = (() => {
  if (Platform.OS !== 'web' || typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return false;
  if (!CSS.supports('backdrop-filter', 'blur(1px)') && !CSS.supports('-webkit-backdrop-filter', 'blur(1px)')) return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return (nav.deviceMemory ?? 8) > 4 && (nav.hardwareConcurrency ?? 8) > 4;
})();

/** True when glass surfaces are actually translucent (for callers that tune contrast). */
export function useGlassActive() {
  const { reduceTransparency } = useTheme();
  return (nativeGlass || webBlur) && !reduceTransparency;
}

type Props = ViewProps & {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Floating chrome (tab bar, toasts) gets a soft drop shadow. */
  elevated?: boolean;
  /** Native visual effects cannot reliably fade with a parent view. */
  fading?: boolean;
  /** Edge-to-edge bars draw only the hairline facing the content. */
  edge?: 'all' | 'top' | 'bottom' | 'none';
};

/** Liquid-glass surface for chrome only (bars, tab bar, toasts), never for list content. */
export function Glass({ children, style, elevated, fading, edge = 'all', ...rest }: Props) {
  const { colors, scheme, reduceTransparency } = useTheme();
  if (nativeGlass && !reduceTransparency && !fading) {
    return (
      <GlassView {...rest} glassEffectStyle="regular" colorScheme={scheme} style={style}>
        {children}
      </GlassView>
    );
  }
  const frosted = webBlur && !reduceTransparency;
  const filter = `blur(${glassBlur.nav}px) saturate(180%)`;
  const border =
    edge === 'all'
      ? { borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder, borderTopColor: colors.glassHighlight }
      : edge === 'bottom'
        ? { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.glassBorder }
        : edge === 'top'
          ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.glassBorder }
          : null;
  const shadows = elevated && Platform.OS !== 'android' ? `0 5px 16px ${colors.shadow}` : null;
  return (
    <View
      {...rest}
      style={[
        { backgroundColor: frosted ? colors.glass : colors.glassFallback },
        border,
        shadows ? { boxShadow: shadows } : null,
        // Web-only CSS; react-native-web forwards these as inline styles.
        frosted ? ({ backdropFilter: filter, WebkitBackdropFilter: filter } as unknown as ViewStyle) : null,
        style,
      ]}
    >
      {children}
    </View>
  );
}

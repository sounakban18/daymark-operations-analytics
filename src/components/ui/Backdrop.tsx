import { memo, type ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';

// The wallpaper: three soft tint blobs over the background color. Glass only
// reads as glass over color, and because the blobs are already soft, cards can
// be plain translucent layers (no blur) and still look frosted.
//
// Cost: it is static. Web paints one CSS gradient layer for the whole app
// (root layout). Native draws one SVG per screen (opaque screens keep native
// push transitions clean); it never re-renders unless the theme changes.
const BLOBS = [
  { id: 'a', cx: 10, cy: 0, rx: 80, ry: 42 },
  { id: 'b', cx: 100, cy: 38, rx: 70, ry: 36 },
  { id: 'c', cx: 25, cy: 100, rx: 85, ry: 40 },
] as const;

export const Backdrop = memo(function Backdrop() {
  const { colors, reduceTransparency } = useTheme();
  if (reduceTransparency) return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]} />;
  const tints = [colors.ambientA, colors.ambientB, colors.ambientC];
  if (Platform.OS === 'web') {
    const image = BLOBS.map((b, i) => `radial-gradient(${b.rx}% ${b.ry}% at ${b.cx}% ${b.cy}%, ${tints[i]} 0%, transparent 100%)`).join(
      ', ',
    );
    return (
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.background, backgroundImage: image } as unknown as ViewStyle]}
      />
    );
  }
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.background }]}>
      <Svg width="100%" height="100%">
        <Defs>
          {BLOBS.map((b, i) => (
            <RadialGradient key={b.id} id={b.id} cx="50%" cy="50%" rx="50%" ry="50%" fx="50%" fy="50%">
              <Stop offset="0" stopColor={tints[i]} stopOpacity={1} />
              <Stop offset="1" stopColor={tints[i]} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {BLOBS.map((b) => (
          <Rect
            key={b.id}
            x={b.cx - b.rx + '%'}
            y={b.cy - b.ry + '%'}
            width={2 * b.rx + '%'}
            height={2 * b.ry + '%'}
            fill={`url(#${b.id})`}
          />
        ))}
      </Svg>
    </View>
  );
});

/**
 * Full-screen container that shows the wallpaper. On web the root layout
 * already paints it once, so this stays transparent; native screens paint their
 * own. `opaque` always paints it (content inside a Modal, above the root wallpaper).
 */
export function Canvas({
  children,
  style,
  opaque,
  main,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  opaque?: boolean;
  /** This screen's main content, for screen readers and skip links. */
  main?: boolean;
}) {
  return (
    <View role={main ? 'main' : undefined} style={[{ flex: 1 }, style]}>
      {Platform.OS === 'web' && !opaque ? null : <Backdrop />}
      {children}
    </View>
  );
}

/** Screen-level solid color on native; transparent on web so the one root wallpaper shows through. */
export function nativeOnly(color: string): string {
  return Platform.OS === 'web' ? 'transparent' : color;
}

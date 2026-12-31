import { useEffect, useState } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { motion, radius, space } from '@/theme/tokens';

import { iosEase } from './Motion';
import { Txt } from './Text';

export type Bar = { key: string; label: string; value: number; highlight?: boolean };

/**
 * Small dependency-free bar chart. Every bar carries its value as text, the
 * whole chart has a text summary for screen readers, and bars grow in once on
 * mount (skipped with reduced motion).
 */
export function BarChart({ data, height = 120, summary }: { data: Bar[]; height?: number; summary: string }) {
  const { colors, reduceMotion } = useTheme();
  const [grow] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(grow, { toValue: 1, duration: motion.chart, easing: iosEase, useNativeDriver: true }).start();
  }, [grow, reduceMotion]);

  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={{ gap: space.xs }}>
      <View style={{ height, justifyContent: 'flex-end' }}>
        {/* Gridlines at 0 / 50 / 100% of the max */}
        {[0, 0.5, 1].map((f) => (
          <View key={f} style={[styles.grid, { bottom: f * (height - 18), borderColor: colors.chartGrid }]} />
        ))}
        <View style={styles.bars}>
          {data.map((d) => {
            const h = Math.max(d.value ? 6 : 2, (d.value / max) * (height - 18));
            return (
              <View key={d.key} style={styles.col}>
                <Txt variant="caption" numeric tone={d.value ? 'default' : 'subtle'} style={{ fontSize: 11 }}>
                  {d.value}
                </Txt>
                <Animated.View
                  style={[
                    styles.bar,
                    {
                      height: h,
                      backgroundColor: d.value ? colors.accent : colors.chartTrack,
                      opacity: d.highlight || !d.value ? 1 : 0.4,
                      transform: [{ scaleY: grow }],
                      transformOrigin: 'bottom',
                    },
                  ]}
                />
              </View>
            );
          })}
        </View>
      </View>
      <View style={styles.bars}>
        {data.map((d) => (
          <Txt
            key={d.key}
            variant="caption"
            tone={d.highlight ? 'default' : 'subtle'}
            style={[styles.axis, { fontSize: 11 }]}
            numberOfLines={1}
          >
            {d.label}
          </Txt>
        ))}
      </View>
    </View>
  );
}

export type Segment = { key: string; label: string; value: number; color: string };

/** Stacked proportion bar + legend with explicit counts (never color alone). */
export function SegmentBar({ data, summary }: { data: Segment[]; summary: string }) {
  const { colors } = useTheme();
  const total = data.reduce((n, d) => n + d.value, 0);
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary} style={{ gap: space.sm }}>
      <View style={[styles.track, { backgroundColor: colors.chartTrack }]}>
        {total ? data.filter((d) => d.value).map((d) => <View key={d.key} style={{ flex: d.value, backgroundColor: d.color }} />) : null}
      </View>
      <View style={styles.legend}>
        {data.map((d) => (
          <View key={d.key} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: d.color }]} />
            <Txt variant="caption" tone="muted" numeric>
              {d.label} {d.value}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { position: 'absolute', left: 0, right: 0, borderTopWidth: StyleSheet.hairlineWidth },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  col: { flex: 1, alignItems: 'center', gap: 4 },
  bar: { width: '100%', maxWidth: 28, borderRadius: radius.sm, borderBottomLeftRadius: 3, borderBottomRightRadius: 3 },
  axis: { flex: 1, textAlign: 'center' },
  track: { height: 8, borderRadius: radius.pill, overflow: 'hidden', flexDirection: 'row', gap: 2 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 4 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});

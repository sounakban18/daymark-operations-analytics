import { View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';

import { useTheme } from '@/theme/ThemeProvider';
import { curve } from '@/theme/tokens';

import { Txt } from './ui';

/** Daymark mark as an iOS app icon: tint squircle, day-dot with four ticks in white. */
export function LogoMark({ size = 36 }: { size?: number }) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityLabel="Daymark"
      accessibilityRole="image"
      style={{
        width: size,
        height: size,
        borderRadius: size * 0.225,
        backgroundColor: colors.primary,
        ...curve,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Svg width={size * 0.6} height={size * 0.6} viewBox="0 0 24 24">
        <Circle cx={12} cy={12} r={3.5} fill={colors.onPrimary} />
        <Circle cx={12} cy={12} r={7} stroke={colors.onPrimary} strokeOpacity={0.7} strokeWidth={1.1} strokeDasharray="2 2.5" fill="none" />
        {[0, 90, 180, 270].map((a) => (
          <Line
            key={a}
            x1={12}
            y1={1}
            x2={12}
            y2={4}
            stroke={colors.onPrimary}
            strokeWidth={1.6}
            strokeLinecap="round"
            transform={`rotate(${a} 12 12)`}
          />
        ))}
      </Svg>
    </View>
  );
}

export function Wordmark() {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <LogoMark size={32} />
      <Txt variant="heading">Daymark</Txt>
    </View>
  );
}

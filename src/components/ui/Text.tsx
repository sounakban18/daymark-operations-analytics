import { Text, type TextProps } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { type as typeScale, type Palette, type TypeVariant } from '@/theme/tokens';

export type Tone = 'default' | 'muted' | 'subtle' | 'primary' | 'secondary' | 'success' | 'warning' | 'danger' | 'onPrimary';

const toneKey: Record<Tone, keyof Palette> = {
  default: 'text',
  muted: 'textMuted',
  subtle: 'textSubtle',
  primary: 'primary',
  secondary: 'secondary',
  success: 'success',
  warning: 'warning',
  danger: 'danger',
  onPrimary: 'onPrimary',
};

type Props = TextProps & { variant?: TypeVariant; tone?: Tone; numeric?: boolean; strike?: boolean };

/** Themed text. Font scaling is left on (accessibility). */
export function Txt({ variant = 'body', tone = 'default', numeric, strike, style, ...rest }: Props) {
  const { colors } = useTheme();
  return (
    <Text
      {...rest}
      style={[
        typeScale[variant],
        { color: colors[toneKey[tone]] },
        numeric && { fontVariant: ['tabular-nums'] },
        strike && { textDecorationLine: 'line-through' },
        style,
      ]}
    />
  );
}

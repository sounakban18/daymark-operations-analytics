import { Delete, type LucideIcon } from 'lucide-react-native';
import { useEffect, useId, useState } from 'react';
import { ActivityIndicator, Animated, Platform, StyleSheet, View } from 'react-native';

import { Pressy, Txt } from '@/components/ui';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

// Only the most recently mounted pad takes hardware-keyboard digits (web).
const keyboardStack: string[] = [];
const LETTERS: Record<string, string> = { 2: 'ABC', 3: 'DEF', 4: 'GHI', 5: 'JKL', 6: 'MNO', 7: 'PQRS', 8: 'TUV', 9: 'WXYZ' };

type Props = {
  /** Called with 4 digits; resolve true when accepted, false to shake and clear. */
  onComplete: (pin: string) => Promise<boolean>;
  error?: string | null;
  disabled?: boolean;
  /** Optional key left of 0 (biometric unlock). */
  extra?: { icon: LucideIcon; label: string; onPress: () => void };
};

/** WhatsApp-style 4-dot PIN entry with an on-screen keypad (and digits/Backspace on a keyboard). */
export function PinPad({ onComplete, error, disabled, extra }: Props) {
  const { colors, reduceMotion } = useTheme();
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [shake] = useState(() => new Animated.Value(0));
  const padId = useId();

  const submit = async (full: string) => {
    setBusy(true);
    const ok = await onComplete(full).catch(() => false);
    setBusy(false);
    setPin('');
    if (!ok && !reduceMotion) {
      shake.setValue(0);
      Animated.sequence(
        [-10, 10, -6, 6, 0].map((toValue) => Animated.timing(shake, { toValue, duration: 50, useNativeDriver: true })),
      ).start();
    }
  };
  const press = (d: string) => {
    if (busy || disabled || pin.length >= 4) return;
    const next = pin + d;
    setPin(next);
    if (next.length === 4) void submit(next);
  };
  const back = () => !busy && setPin((p) => p.slice(0, -1));

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    keyboardStack.push(padId);
    return () => void keyboardStack.splice(keyboardStack.indexOf(padId), 1);
  }, [padId]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (keyboardStack[keyboardStack.length - 1] !== padId || typeof e.key !== 'string') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === 'Backspace') back();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // iOS passcode keys: filled circles for digits; the side keys are bare symbols.
  const key = (label: string, onPress: () => void, child: React.ReactNode, a11y: string, filled = true) => (
    <Pressy
      key={label}
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      focusRadius={40}
      style={({ pressed, hovered }) => [
        styles.key,
        {
          backgroundColor: pressed
            ? colors.surfaceRaised
            : filled
              ? hovered
                ? colors.surfaceMuted
                : colors.fill
              : hovered
                ? colors.surfaceMuted
                : 'transparent',
        },
      ]}
    >
      {child}
    </Pressy>
  );
  const digit = (d: string) =>
    key(
      d,
      () => press(d),
      <>
        <Txt style={[styles.digit, { color: colors.text }]}>{d}</Txt>
        {LETTERS[d] ? <Txt style={[styles.letters, { color: colors.text }]}>{LETTERS[d]}</Txt> : null}
      </>,
      d,
    );

  const Extra = extra?.icon;
  return (
    <View style={{ alignItems: 'center', gap: space.lg }}>
      <Animated.View
        style={[styles.dots, { transform: [{ translateX: shake }] }]}
        accessible
        accessibilityLabel={`${pin.length} of 4 digits entered`}
        accessibilityLiveRegion="polite"
      >
        {busy ? (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Checking" />
        ) : (
          [0, 1, 2, 3].map((i) => (
            <View
              key={i}
              style={[
                styles.dot,
                { borderColor: error ? colors.danger : colors.text },
                i < pin.length && { backgroundColor: error ? colors.danger : colors.text },
              ]}
            />
          ))
        )}
      </Animated.View>
      <Txt
        variant="bodySmall"
        tone="danger"
        style={{ minHeight: 40, textAlign: 'center', maxWidth: 300 }}
        accessibilityRole={error ? 'alert' : undefined}
        accessibilityLiveRegion="assertive"
      >
        {error ?? ''}
      </Txt>
      <View style={styles.grid}>
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(digit)}
        {Extra && extra ? (
          key('extra', extra.onPress, <Extra size={30} color={colors.primary} strokeWidth={1.8} />, extra.label, false)
        ) : (
          <View style={styles.key} />
        )}
        {digit('0')}
        {key('back', back, <Delete size={26} color={colors.text} strokeWidth={1.8} />, 'Delete last digit', false)}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 22, height: 24, alignItems: 'center' },
  dot: { width: 13, height: 13, borderRadius: 7, borderWidth: 1.5 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', width: 3 * 78 + 2 * 24, columnGap: 24, rowGap: 14 },
  key: { width: 78, height: 78, borderRadius: 39, alignItems: 'center', justifyContent: 'center' },
  digit: { fontSize: 34, lineHeight: 38, fontWeight: '400' },
  letters: { fontSize: 9, lineHeight: 11, fontWeight: '700', letterSpacing: 2 },
});

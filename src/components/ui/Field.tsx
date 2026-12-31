import { Check, Search, X } from 'lucide-react-native';
import { forwardRef, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  Animated,
  Platform,
  ScrollView,
  StyleSheet,
  Switch,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputProps,
} from 'react-native';

import { tapSelection } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space, type as typeScale } from '@/theme/tokens';

import { Pressy } from './Pressy';
import { Txt } from './Text';

type FieldProps = TextInputProps & { label: string; error?: string; hint?: string; hideLabel?: boolean };

/** iOS field: gray fill, no border; a soft tinted ring while focused (web keyboards need to see focus). */
export const TextField = forwardRef<ComponentRef<typeof TextInput>, FieldProps>(function TextField(
  { label, error, hint, hideLabel, style, multiline, ...rest },
  ref,
) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      {!hideLabel && (
        <Txt variant="caption" tone="muted" style={styles.fieldLabel}>
          {label}
        </Txt>
      )}
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.textSubtle}
        selectionColor={colors.primary}
        multiline={multiline}
        {...rest}
        onFocus={(e) => {
          setFocused(true);
          rest.onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          rest.onBlur?.(e);
        }}
        style={[
          styles.input,
          typeScale.body,
          {
            color: colors.text,
            backgroundColor: focused ? colors.surface : colors.fill,
            borderColor: error ? colors.danger : focused ? colors.primary : 'transparent',
          },
          focused && { boxShadow: `0 0 0 4px ${error ? colors.dangerSurface : colors.primarySurface}` },
          Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
          multiline && { minHeight: 104, textAlignVertical: 'top', paddingTop: 12 },
          style,
        ]}
      />
      {error ? (
        <Txt variant="caption" tone="danger" accessibilityLiveRegion="polite" style={styles.fieldLabel}>
          {error}
        </Txt>
      ) : hint ? (
        <Txt variant="caption" tone="subtle" style={styles.fieldLabel}>
          {hint}
        </Txt>
      ) : null}
    </View>
  );
});

/** iOS search bar: gray capsule, magnifier, clear button. */
export function SearchField({
  value,
  onChangeText,
  placeholder = 'Search',
  label = 'Search',
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  label?: string;
}) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View
      style={[
        styles.search,
        {
          backgroundColor: focused ? colors.surface : colors.card,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: focused ? colors.primary : colors.glassBorder,
        },
        focused && { boxShadow: `0 0 0 3px ${colors.primarySurface}` },
      ]}
    >
      <Search size={19} color={colors.textSubtle} strokeWidth={2} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textSubtle}
        selectionColor={colors.primary}
        accessibilityLabel={label}
        returnKeyType="search"
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={[
          typeScale.body,
          { flex: 1, minWidth: 0, color: colors.text, minHeight: 44 },
          Platform.OS === 'web' && ({ outlineStyle: 'none' } as object),
        ]}
      />
      {value ? (
        <Pressy
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={12}
          style={[styles.clear, { backgroundColor: colors.textSubtle }]}
        >
          <X size={11} color={colors.surface} strokeWidth={3} />
        </Pressy>
      ) : null}
    </View>
  );
}

/** Reminders-style round checkmark. */
export function Checkbox({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  const { colors } = useTheme();
  return (
    <Pressy
      onPress={() => onChange(!checked)}
      disabled={disabled}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked, disabled }}
      style={styles.checkHit}
      focusRadius={999}
    >
      <View
        style={[
          styles.check,
          checked ? { borderColor: colors.primary, backgroundColor: colors.primary } : { borderColor: colors.textSubtle },
          disabled && { opacity: 0.4 },
        ]}
      >
        {checked ? <Check size={14} color={colors.onPrimary} strokeWidth={3.2} /> : null}
      </View>
    </Pressy>
  );
}

/** iOS segmented control: one thumb that springs to the chosen option. Accessible as a tablist. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string; count?: number }[];
  label: string;
}) {
  const { colors, scheme, reduceMotion } = useTheme();
  // Narrow phones: tighter options, so three fit without scrolling.
  const narrow = useWindowDimensions().width < 360;
  const [layouts, setLayouts] = useState<Partial<Record<T, { x: number; width: number }>>>({});
  const [x] = useState(() => new Animated.Value(0));
  const [w] = useState(() => new Animated.Value(0));
  const placed = useRef(false);
  const target = layouts[value];
  useEffect(() => {
    if (!target) return;
    // First placement (and reduced motion) jumps; later changes spring. Left/width can't use the native driver; it's one view.
    if (!placed.current || reduceMotion) {
      x.setValue(target.x);
      w.setValue(target.width);
      placed.current = true;
      return;
    }
    const spring = { damping: 22, stiffness: 260, mass: 0.8, useNativeDriver: false } as const;
    Animated.parallel([
      Animated.spring(x, { toValue: target.x, ...spring }),
      Animated.spring(w, { toValue: target.width, ...spring }),
    ]).start();
  }, [target, x, w, reduceMotion]);
  const dark = scheme === 'dark';
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={styles.segScroll}
      contentContainerStyle={styles.segScrollContent}
    >
      <View style={[styles.segTrack, { backgroundColor: colors.fill }]}>
        {target ? (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.segThumb,
              { left: x, width: w, backgroundColor: dark ? colors.surfaceRaised : colors.surface, boxShadow: `0 2px 6px ${colors.shadow}` },
            ]}
          />
        ) : null}
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressy
              key={o.value}
              onPress={() => {
                if (o.value !== value) tapSelection();
                onChange(o.value);
              }}
              onLayout={(e) => {
                const { x: lx, width } = e.nativeEvent.layout;
                setLayouts((prev) =>
                  prev[o.value]?.x === lx && prev[o.value]?.width === width ? prev : { ...prev, [o.value]: { x: lx, width } },
                );
              }}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              accessibilityLabel={o.count !== undefined ? `${o.label}, ${o.count}` : o.label}
              style={[styles.seg, narrow && styles.segNarrow]}
              focusRadius={999}
            >
              <Txt
                variant="label"
                numeric
                style={{ fontSize: 14, color: active ? colors.text : colors.textMuted, fontWeight: active ? '600' : '500' }}
              >
                {o.label}
                {o.count !== undefined ? ` ${o.count}` : ''}
              </Txt>
            </Pressy>
          );
        })}
      </View>
    </ScrollView>
  );
}

/** Single-choice pills (priority, status). The chosen one is filled with the tint. */
export function ChipSelect<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.field}>
      <Txt variant="caption" tone="muted" nativeID={`chips-${label}`} style={styles.fieldLabel}>
        {label}
      </Txt>
      <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabelledBy={`chips-${label}`}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <Pressy
              key={o.value}
              onPress={() => onChange(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={o.label}
              style={({ hovered }) => [
                styles.chip,
                { backgroundColor: active ? colors.primary : hovered ? colors.surfaceRaised : colors.fill },
              ]}
              focusRadius={999}
            >
              {active ? <Check size={14} color={colors.onPrimary} strokeWidth={2.8} /> : null}
              <Txt variant="label" style={{ fontSize: 14, color: active ? colors.onPrimary : colors.text }}>
                {o.label}
              </Txt>
            </Pressy>
          );
        })}
      </View>
    </View>
  );
}

/**
 * iOS switch. iPhone uses Apple's own UISwitch; web and Android get a matching
 * one: 51×31 track, white 27-pt thumb that springs across while the green
 * fades in (opacity + transform on the native driver).
 */
export function Toggle({
  value,
  onValueChange,
  label,
  disabled,
}: {
  value: boolean;
  onValueChange: (v: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  const { colors, scheme, reduceMotion } = useTheme();
  const [v] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) v.setValue(value ? 1 : 0);
    else Animated.spring(v, { toValue: value ? 1 : 0, damping: 17, stiffness: 320, mass: 0.7, useNativeDriver: true }).start();
  }, [value, v, reduceMotion]);
  const change = (next: boolean) => {
    tapSelection();
    onValueChange(next);
  };
  if (Platform.OS === 'ios') {
    return (
      <Switch
        value={value}
        onValueChange={change}
        disabled={disabled}
        accessibilityLabel={label}
        trackColor={{ true: colors.toggleOn, false: colors.surfaceRaised }}
        ios_backgroundColor={colors.surfaceRaised}
      />
    );
  }
  return (
    <Pressy
      onPress={() => change(!value)}
      disabled={disabled}
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      hitSlop={8}
      focusRadius={16}
      style={[styles.switch, disabled && { opacity: 0.4 }]}
    >
      <View style={[styles.switchTrack, { backgroundColor: colors.surfaceRaised }]} />
      <Animated.View style={[styles.switchTrack, { backgroundColor: colors.toggleOn, opacity: v }]} />
      <Animated.View
        style={[
          styles.switchThumb,
          {
            backgroundColor: scheme === 'dark' ? colors.text : colors.surface,
            boxShadow: `0 2px 6px ${colors.shadow}`,
            transform: [{ translateX: v.interpolate({ inputRange: [0, 1], outputRange: [2, 22] }) }],
          },
        ]}
      />
    </Pressy>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs + 2 },
  fieldLabel: { fontSize: 13, lineHeight: 18, paddingHorizontal: space.xs },
  input: { borderWidth: 1.5, borderRadius: radius.control, paddingHorizontal: 14, paddingVertical: 12, minHeight: 48, ...curve },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderRadius: radius.pill, paddingHorizontal: space.md },
  clear: { width: 18, height: 18, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  checkHit: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  check: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  segTrack: { flexDirection: 'row', borderRadius: radius.pill, padding: 2 },
  segThumb: { position: 'absolute', top: 2, bottom: 2, borderRadius: radius.pill },
  // The track stays 38 tall; each option's touch area reaches 44 past it, and the scroller leaves room for that.
  segNarrow: { paddingHorizontal: 10 },
  segScroll: { marginVertical: -3 },
  segScrollContent: { paddingVertical: 3 },
  seg: {
    minHeight: 44,
    marginVertical: -5,
    paddingHorizontal: 16,
    borderRadius: radius.pill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  switch: { width: 51, height: 31 },
  switchTrack: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16 },
  switchThumb: { position: 'absolute', top: 2, width: 27, height: 27, borderRadius: 14 },
  chip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, borderRadius: radius.pill },
});

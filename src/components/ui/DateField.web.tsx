import { createElement, useState } from 'react';
import { View } from 'react-native';

import { fromLocalInputValue, toLocalInputValue } from '@/lib/dates';
import { useTheme } from '@/theme/ThemeProvider';
import { fonts, radius } from '@/theme/tokens';

import { Button } from './Button';
import { Txt } from './Text';

export type DateFieldProps = { label: string; value: string | null; onChange: (iso: string | null) => void; error?: string };

/** Web: native <input type="datetime-local"> (accessible, keyboard-friendly, local time zone). */
export function DateField({ label, value, onChange, error }: DateFieldProps) {
  const { colors, scheme } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="caption" tone="muted" style={{ fontSize: 13, lineHeight: 18, paddingHorizontal: 4 }}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        {createElement('input', {
          type: 'datetime-local',
          'aria-label': label,
          'aria-invalid': !!error,
          value: toLocalInputValue(value),
          onChange: (e: { target: { value: string } }) => onChange(fromLocalInputValue(e.target.value)),
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
          style: {
            flex: 1,
            minHeight: 48,
            boxSizing: 'border-box',
            padding: '10px 14px',
            borderRadius: radius.control,
            border: `1.5px solid ${error ? colors.danger : focused ? colors.primary : 'transparent'}`,
            boxShadow: focused ? `0 0 0 4px ${colors.primarySurface}` : 'none',
            outline: 'none',
            background: colors.inputBackground,
            color: colors.text,
            fontFamily: fonts.text,
            fontSize: 16,
            colorScheme: scheme,
          },
        })}
        {value ? <Button label="Clear" variant="ghost" size="sm" onPress={() => onChange(null)} /> : null}
      </View>
      {error ? (
        <Txt variant="caption" tone="danger">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

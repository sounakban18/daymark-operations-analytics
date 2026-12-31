import DateTimePicker from '@react-native-community/datetimepicker';
import { useState } from 'react';
import { Platform, View } from 'react-native';

import { formatDue } from '@/lib/dates';
import { useTheme } from '@/theme/ThemeProvider';

import { Button } from './Button';
import { Txt } from './Text';

export type DateFieldProps = { label: string; value: string | null; onChange: (iso: string | null) => void; error?: string };

/** Native: platform date then time picker. (Web uses DateField.web.tsx.) */
export function DateField({ label, value, onChange, error }: DateFieldProps) {
  const { colors, scheme } = useTheme();
  const [mode, setMode] = useState<'date' | 'time' | null>(null);
  const current = value ? new Date(value) : new Date();
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="caption" tone="muted" style={{ fontSize: 13, lineHeight: 18, paddingHorizontal: 4 }}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button
          variant="secondary"
          label={value ? formatDue(value) : 'No due date'}
          onPress={() => setMode('date')}
          accessibilityHint="Opens a date picker"
          style={{ flex: 1 }}
        />
        {value ? <Button label="Clear" variant="ghost" onPress={() => onChange(null)} /> : null}
      </View>
      {mode ? (
        <DateTimePicker
          value={current}
          mode={mode}
          display={Platform.OS === 'ios' ? 'inline' : 'default'}
          accentColor={colors.primary}
          themeVariant={scheme}
          onChange={(event, d) => {
            if (event.type === 'dismissed' || !d) {
              setMode(null);
              return;
            }
            onChange(d.toISOString());
            setMode(mode === 'date' ? 'time' : null);
          }}
        />
      ) : null}
      {error ? (
        <Txt variant="caption" tone="danger">
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

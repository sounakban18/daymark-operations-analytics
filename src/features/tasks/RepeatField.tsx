import { Repeat } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { ChipSelect, DateField, Pressy, TextField, Txt } from '@/components/ui';
import { PickerField } from '@/components/ui/Picker';
import { tapSelection } from '@/lib/haptics';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

import { repeatSummary, withFrequency, withStart, type EndType, type RepeatRule } from './recurrence';

// Sunday first, matching Date.getDay(); the letters read like a calendar row.
const DAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Simple until asked: "Does not repeat" shows nothing else. */
export function RepeatField({ value, onChange }: { value: RepeatRule; onChange: (r: RepeatRule) => void }) {
  const { colors } = useTheme();
  const on = value.frequency !== 'none';
  return (
    <View style={{ gap: space.lg }}>
      <PickerField
        label="Repeat"
        value={value.frequency}
        onChange={(f) => onChange(withFrequency(value, (f ?? 'none') as RepeatRule['frequency']))}
        options={[
          { value: 'none', label: 'Does not repeat' },
          { value: 'daily', label: 'Daily' },
          { value: 'weekly', label: 'Weekly' },
          { value: 'monthly', label: 'Monthly' },
        ]}
      />
      {on ? (
        <>
          <DateField label="Starts" value={value.startAt} onChange={(d) => onChange(withStart(value, d))} />
          {value.frequency === 'weekly' ? (
            <View style={{ gap: space.xs + 2 }}>
              <Txt variant="caption" tone="muted" style={styles.label}>
                On these days
              </Txt>
              <View style={styles.days}>
                {DAYS.map((letter, day) => {
                  const active = value.weekdays.includes(day);
                  return (
                    <Pressy
                      key={day}
                      onPress={() => {
                        tapSelection();
                        onChange({ ...value, weekdays: active ? value.weekdays.filter((d) => d !== day) : [...value.weekdays, day] });
                      }}
                      accessibilityRole="checkbox"
                      accessibilityLabel={DAY_NAMES[day]}
                      accessibilityState={{ checked: active }}
                      focusRadius={999}
                      style={[styles.day, { backgroundColor: active ? colors.primary : colors.fill }]}
                    >
                      <Txt variant="label" style={{ fontSize: 14, color: active ? colors.onPrimary : colors.text }}>
                        {letter}
                      </Txt>
                    </Pressy>
                  );
                })}
              </View>
            </View>
          ) : null}
          {value.frequency === 'monthly' ? (
            <TextField
              label="Day of the month"
              value={value.monthDay ? String(value.monthDay) : ''}
              onChangeText={(t) => onChange({ ...value, monthDay: Number(t.replace(/\D/g, '').slice(0, 2)) })}
              keyboardType="number-pad"
              hint="In shorter months it repeats on the last day."
            />
          ) : null}
          <ChipSelect
            label="Ends"
            value={value.endType}
            onChange={(e: EndType) => onChange({ ...value, endType: e })}
            options={[
              { value: 'never', label: 'Never' },
              { value: 'on_date', label: 'On a date' },
              { value: 'after', label: 'After a number of times' },
            ]}
          />
          {value.endType === 'on_date' ? (
            <DateField label="Last day" value={value.endDate} onChange={(d) => onChange({ ...value, endDate: d })} />
          ) : null}
          {value.endType === 'after' ? (
            <TextField
              label="How many times"
              value={value.endCount ? String(value.endCount) : ''}
              onChangeText={(t) => onChange({ ...value, endCount: Number(t.replace(/\D/g, '').slice(0, 4)) })}
              keyboardType="number-pad"
            />
          ) : null}
          <View style={[styles.summary, { backgroundColor: colors.fill }]} accessibilityLiveRegion="polite">
            <Repeat size={16} color={colors.textMuted} strokeWidth={2.2} />
            <Txt variant="bodySmall" tone="muted" style={{ flex: 1 }}>
              {repeatSummary(value)}. Each one appears at this time as its own task, for the same people.
            </Txt>
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, lineHeight: 18, paddingHorizontal: space.xs },
  days: { flexDirection: 'row', justifyContent: 'space-between', gap: 4 },
  day: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  summary: { flexDirection: 'row', gap: space.sm, padding: space.md, borderRadius: 14 },
});

import { Check, ChevronsUpDown } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

import { Button } from './Button';
import { Avatar } from './Feedback';
import { SearchField } from './Field';
import { ListRow } from './Layout';
import { Sheet } from './Overlay';
import { Pressy } from './Pressy';
import { Txt } from './Text';

export type PickerOption = { value: string; label: string; subtitle?: string; avatar?: string | null };

type Props = {
  label: string;
  value: string | null;
  options: PickerOption[];
  onChange: (v: string | null) => void;
  placeholder?: string;
  allowNone?: string; // label for the "none" choice, if allowed
  disabled?: boolean;
  disabledReason?: string;
  people?: boolean;
};

/** Field that opens a searchable list in a sheet. Works on phone + desktop. */
export function PickerField({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose…',
  allowNone,
  disabled,
  disabledReason,
  people,
}: Props) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const current = options.find((o) => o.value === value);
  const filtered = options.filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  const choose = (v: string | null) => {
    onChange(v);
    setOpen(false);
    setSearch('');
  };
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="caption" tone="muted" style={{ fontSize: 13, lineHeight: 18, paddingHorizontal: space.xs }}>
        {label}
      </Txt>
      <Pressy
        onPress={() => setOpen(true)}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${current?.label ?? allowNone ?? placeholder}`}
        accessibilityHint={disabled ? disabledReason : 'Opens a list to choose from'}
        style={({ hovered }) => [
          styles.field,
          { backgroundColor: hovered ? colors.surfaceRaised : colors.inputBackground },
          disabled && { opacity: 0.6 },
        ]}
      >
        {people && current ? <Avatar name={current.label} path={current.avatar} size={24} /> : null}
        <Txt style={{ flex: 1 }} tone={current ? 'default' : 'subtle'} numberOfLines={1}>
          {current?.label ?? (value === null && allowNone ? allowNone : placeholder)}
        </Txt>
        {!disabled ? <ChevronsUpDown size={17} color={colors.textSubtle} strokeWidth={2.2} /> : null}
      </Pressy>
      {disabled && disabledReason ? (
        <Txt variant="caption" tone="subtle">
          {disabledReason}
        </Txt>
      ) : null}
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        {options.length > 8 ? <SearchField value={search} onChangeText={setSearch} label={`Search ${label}`} /> : null}
        <View>
          {allowNone ? (
            <ListRow
              title={allowNone}
              onPress={() => choose(null)}
              trailing={value === null ? <Check size={18} color={colors.primary} /> : null}
              selected={value === null}
            />
          ) : null}
          {filtered.map((o) => (
            <ListRow
              key={o.value}
              title={o.label}
              subtitle={o.subtitle}
              leading={people ? <Avatar name={o.label} path={o.avatar} /> : undefined}
              onPress={() => choose(o.value)}
              selected={o.value === value}
              trailing={o.value === value ? <Check size={18} color={colors.primary} /> : null}
            />
          ))}
          {!filtered.length ? (
            <Txt tone="subtle" style={{ padding: space.lg, textAlign: 'center' }}>
              No matches
            </Txt>
          ) : null}
        </View>
      </Sheet>
    </View>
  );
}

/** Several people, chosen from a list with checkmarks. The first one chosen leads. */
export function PeoplePickerField({
  label,
  value,
  options,
  onChange,
  emptyLabel = 'Nobody yet',
  leadLabel,
}: {
  label: string;
  value: string[];
  options: PickerOption[];
  onChange: (v: string[]) => void;
  emptyLabel?: string;
  /** Marks the first person chosen, when that means something. */
  leadLabel?: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const chosen = value.map((v) => options.find((o) => o.value === v));
  const names = chosen.flatMap((o) => (o ? [o.label] : []));
  const summary = !value.length
    ? emptyLabel
    : names.length
      ? names.slice(0, 2).join(', ') + (value.length > 2 ? ` +${value.length - 2}` : '')
      : `${value.length} ${value.length === 1 ? 'person' : 'people'}`;
  const filtered = options.filter((o) => o.label.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <View style={{ gap: 6 }}>
      <Txt variant="caption" tone="muted" style={{ fontSize: 13, lineHeight: 18, paddingHorizontal: space.xs }}>
        {label}
      </Txt>
      <Pressy
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${summary}`}
        accessibilityHint="Opens a list to choose one or more people"
        style={({ hovered }) => [styles.field, { backgroundColor: hovered ? colors.surfaceRaised : colors.fill }]}
      >
        {chosen[0] ? <Avatar name={chosen[0].label} path={chosen[0].avatar} size={24} /> : null}
        <Txt style={{ flex: 1 }} tone={value.length ? 'default' : 'subtle'} numberOfLines={1}>
          {summary}
        </Txt>
        <ChevronsUpDown size={17} color={colors.textSubtle} strokeWidth={2.2} />
      </Pressy>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label} footer={<Button label="Done" onPress={() => setOpen(false)} />}>
        {options.length > 8 ? <SearchField value={search} onChangeText={setSearch} label={`Search ${label}`} /> : null}
        <View>
          {filtered.map((o) => {
            const on = value.includes(o.value);
            return (
              <ListRow
                key={o.value}
                title={o.label}
                subtitle={leadLabel && value[0] === o.value && value.length > 1 ? leadLabel : o.subtitle}
                leading={<Avatar name={o.label} path={o.avatar} />}
                onPress={() => onChange(on ? value.filter((v) => v !== o.value) : [...value, o.value])}
                selected={on}
                accessibilityLabel={`${o.label}${on ? ', chosen' : ''}`}
                trailing={on ? <Check size={18} color={colors.primary} /> : null}
              />
            );
          })}
          {!filtered.length ? (
            <Txt tone="subtle" style={{ padding: space.lg, textAlign: 'center' }}>
              No matches
            </Txt>
          ) : null}
        </View>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    borderRadius: radius.control,
    paddingHorizontal: 14,
  },
});

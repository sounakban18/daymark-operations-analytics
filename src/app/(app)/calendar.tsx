import { useRouter } from 'expo-router';
import { CalendarCheck, ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { TopActions } from '@/components/AppShell';
import { RequirePermission } from '@/components/Guard';
import {
  Button,
  EmptyState,
  ErrorState,
  IconButton,
  LoadingState,
  PageHeader,
  Pressy,
  Screen,
  SectionTitle,
  Segmented,
  Txt,
  glassCard,
} from '@/components/ui';
import { useDatedTasks } from '@/features/tasks/api';
import { TaskRow } from '@/features/tasks/components';
import { addDays, bucketAgenda, formatLongDay, isSameDay, startOfDay, startOfWeek } from '@/lib/dates';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space } from '@/theme/tokens';

const monthFmt = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });
const dowFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

function CalendarScreen() {
  const account = useAccount();
  const { can } = useAuth();
  const canCreate = can('tasks.create');
  const router = useRouter();
  const { colors } = useTheme();
  const [scope, setScope] = useState<'mine' | 'all'>('mine');
  const [selected, setSelected] = useState(() => startOfDay(new Date()));
  const [horizon, setHorizon] = useState(14);
  const q = useDatedTasks(account.userId, scope);
  const now = new Date();
  const weekStart = startOfWeek(selected);
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const tasks = useMemo(() => q.data ?? [], [q.data]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const t of tasks) {
      const k = startOfDay(new Date(t.due_at!)).toDateString();
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [tasks]);

  // Overdue excludes the selected day so nothing is listed twice.
  const overdue = tasks.filter((t) => new Date(t.due_at!) < now && !isSameDay(new Date(t.due_at!), selected));
  const today = startOfDay(now);
  const dayTasks = tasks.filter((t) => isSameDay(new Date(t.due_at!), selected));
  const later = tasks.filter((t) => new Date(t.due_at!) >= addDays(selected, 1));
  const upcoming = bucketAgenda(later, addDays(selected, 1), horizon, now, false);
  const beyond = later.filter((t) => new Date(t.due_at!) >= addDays(selected, 1 + horizon)).length;
  const addForDay = () => {
    // Prefilled at the end of the working day; the form lets you change it.
    const due = new Date(selected);
    due.setHours(17, 0, 0, 0);
    router.push({ pathname: '/tasks/create', params: { due: due.toISOString() } });
  };
  const due48 = tasks.filter((t) => {
    const d = new Date(t.due_at!).getTime();
    return d >= now.getTime() && d - now.getTime() <= 48 * 3600_000;
  }).length;

  return (
    <Screen
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching}
      header={<PageHeader title="Calendar" subtitle="Task deadlines" actions={<TopActions />} />}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
        <Segmented
          label="Show"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'mine', label: 'My tasks' },
            { value: 'all', label: 'Everything I can see' },
          ]}
        />
      </View>

      <View style={[styles.week, glassCard(colors)]}>
        <View style={styles.month}>
          <Txt variant="heading" style={{ flex: 1 }}>
            {monthFmt.format(selected)}
          </Txt>
          <IconButton icon={ChevronLeft} label="Previous week" onPress={() => setSelected(addDays(selected, -7))} />
          <IconButton icon={ChevronRight} label="Next week" onPress={() => setSelected(addDays(selected, 7))} />
        </View>
        <View style={styles.days}>
          {days.map((d) => {
            const active = isSameDay(d, selected);
            const isToday = isSameDay(d, today);
            const n = counts.get(d.toDateString()) ?? 0;
            return (
              <Pressy
                key={d.toISOString()}
                onPress={() => setSelected(d)}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${formatLongDay(d)}${isToday ? ', today' : ''}, ${n} ${n === 1 ? 'deadline' : 'deadlines'}`}
                style={({ hovered }) => [styles.day, hovered && !active ? { backgroundColor: colors.surfaceMuted } : null]}
              >
                {/* Apple Calendar: today in the tint, the chosen day in a filled circle. */}
                <Txt variant="caption" numberOfLines={1} style={{ color: isToday ? colors.primary : colors.textSubtle, fontWeight: '600' }}>
                  {dowFmt.format(d)}
                </Txt>
                <View style={[styles.num, active && { backgroundColor: colors.primary }]}>
                  <Txt
                    variant="heading"
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    numeric
                    style={{
                      color: active ? colors.onPrimary : isToday ? colors.primary : colors.text,
                      fontWeight: active || isToday ? '700' : '500',
                    }}
                  >
                    {d.getDate()}
                  </Txt>
                </View>
                <View style={[styles.dot, { backgroundColor: n ? colors.accent : 'transparent' }]} />
              </Pressy>
            );
          })}
        </View>
      </View>
      {!isSameDay(selected, today) ? (
        <Button label="Jump to today" variant="ghost" size="sm" onPress={() => setSelected(today)} style={{ alignSelf: 'flex-start' }} />
      ) : null}

      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : !tasks.length ? (
        <EmptyState
          icon={CalendarCheck}
          title="No upcoming deadlines"
          body="Tasks with a due date appear here."
          action={canCreate ? { label: 'Add a task for this day', onPress: addForDay } : undefined}
        />
      ) : (
        <>
          <Txt variant="bodySmall" tone={due48 ? 'warning' : 'subtle'}>
            {due48 ? `${due48} ${due48 === 1 ? 'deadline' : 'deadlines'} in the next 48 hours` : 'No deadlines in the next 48 hours'}
          </Txt>
          {overdue.length ? (
            <View>
              <SectionTitle title={`Overdue · ${overdue.length}`} />
              {overdue.map((t) => (
                <TaskRow key={t.id} task={t} showAssignee={scope === 'all'} />
              ))}
            </View>
          ) : null}
          <View>
            <SectionTitle title={isSameDay(selected, today) ? `Today · ${formatLongDay(selected)}` : formatLongDay(selected)} />
            {dayTasks.length ? (
              dayTasks.map((t) => <TaskRow key={t.id} task={t} showAssignee={scope === 'all'} />)
            ) : (
              <Txt tone="subtle" style={{ paddingVertical: space.md }}>
                Nothing due this day.
              </Txt>
            )}
            {canCreate ? (
              <Button
                label="Add a task for this day"
                icon={Plus}
                variant="ghost"
                size="sm"
                onPress={addForDay}
                style={{ alignSelf: 'flex-start' }}
              />
            ) : null}
          </View>
          {upcoming.map((s) => (
            <View key={s.key}>
              <SectionTitle title={s.title} />
              {s.items.map((t) => (
                <TaskRow key={t.id} task={t} showAssignee={scope === 'all'} />
              ))}
            </View>
          ))}
          {beyond ? (
            <Button
              label={`Show later deadlines (${beyond})`}
              variant="secondary"
              onPress={() => setHorizon((h) => h + 30)}
              style={{ alignSelf: 'flex-start' }}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}

export default function CalendarRoute() {
  return (
    <RequirePermission perm={['calendar.read', 'tasks.read']}>
      <CalendarScreen />
    </RequirePermission>
  );
}

const styles = StyleSheet.create({
  month: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.sm },
  week: { borderRadius: radius.surface, padding: space.sm, ...curve },
  days: { flexDirection: 'row', justifyContent: 'space-between', gap: 2 },
  day: { flex: 1, alignItems: 'center', paddingVertical: space.sm, borderRadius: 14, gap: 4, minHeight: 76 },
  num: { width: 36, maxWidth: '100%', aspectRatio: 1, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 5, height: 5, borderRadius: 3 },
});

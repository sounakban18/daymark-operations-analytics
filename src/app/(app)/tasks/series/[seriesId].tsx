import { useLocalSearchParams } from 'expo-router';
import { Pencil, Repeat, Square } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { NoAccess, RequirePermission } from '@/components/Guard';
import {
  Banner,
  Button,
  Card,
  ConfirmDialog,
  ErrorState,
  LoadingState,
  PageHeader,
  Screen,
  SectionTitle,
  Txt,
  useToast,
} from '@/components/ui';
import {
  useSeriesMutations,
  useSeriesTasks,
  useTaskSeries,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
} from '@/features/tasks/api';
import { TaskRow } from '@/features/tasks/components';
import { ruleFromSeries, repeatSummary } from '@/features/tasks/recurrence';
import { TaskForm, useDiscardGuard } from '@/features/tasks/TaskForm';
import { formatDue } from '@/lib/dates';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { space } from '@/theme/tokens';

function SeriesScreen() {
  const { seriesId } = useLocalSearchParams<{ seriesId: string }>();
  const account = useAccount();
  const { can } = useAuth();
  const { colors } = useTheme();
  const toast = useToast();
  const q = useTaskSeries(seriesId);
  const recent = useSeriesTasks(seriesId);
  const m = useSeriesMutations(seriesId);
  const [editing, setEditing] = useState(false);
  const [confirmStop, setConfirmStop] = useState(false);
  // Choosing "Does not repeat" and saving is another way of stopping: it asks too.
  const [stopWith, setStopWith] = useState<TaskInput | null>(null);
  const guard = useDiscardGuard(() => setEditing(false));

  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  const s = q.data;
  if (!s) return <NoAccess what="task" />;

  const personal = s.group_id === null;
  // Mirrors can_manage_task_series; the database has the final say.
  const canManage =
    (s.created_by === account.userId && can('tasks.update_own', s.group_id, personal)) || can('tasks.assign', s.group_id, personal);
  const active = !!s.next_run_at;
  const rule = ruleFromSeries(s);

  return (
    <Screen
      maxWidth={640}
      header={<PageHeader title={s.title} subtitle="Repeating task" back="/tasks" onBack={editing ? guard.attempt : undefined} />}
    >
      <Card>
        <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
          <Repeat size={20} color={colors.primary} strokeWidth={2.2} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt>{repeatSummary(rule, s.time_zone)}</Txt>
            <Txt variant="bodySmall" tone="subtle">
              {s.stopped_at
                ? `Stopped ${formatDue(s.stopped_at)}. Tasks already created stay as they are.`
                : active
                  ? `Next one: ${formatDue(s.next_run_at as string)} (${s.time_zone})`
                  : 'This repeating task has finished.'}
            </Txt>
          </View>
        </View>
        {s.last_error ? <Banner tone="warning" message="The last scheduled task couldn't be created. Daymark will try again." /> : null}
        {canManage && active && !editing ? (
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            <Button label="Edit schedule" icon={Pencil} variant="secondary" size="sm" onPress={() => setEditing(true)} />
            <Button label="Stop repeating" icon={Square} variant="destructive" size="sm" onPress={() => setConfirmStop(true)} />
          </View>
        ) : null}
      </Card>
      {canManage && active && editing ? (
        <>
          <TaskForm
            mode="series"
            repeat={rule}
            initial={{
              title: s.title,
              description: s.description,
              priority: s.priority as TaskPriority,
              status: 'todo' as TaskStatus,
              due_at: s.due_after ? new Date(Date.parse(s.start_at) + intervalMs(s.due_after)).toISOString() : null,
              assignee_id: s.assignee_id,
              co_assignees: s.co_assignees,
              group_id: s.group_id,
              checklist: s.checklist,
            }}
            onCancel={guard.attempt}
            onDirtyChange={guard.setDirty}
            onSubmit={async (input, r) => {
              if (r.frequency === 'none') {
                setStopWith(input);
                setConfirmStop(true);
                return;
              }
              await m.update.mutateAsync({ input, rule: r });
              toast('Changes saved for future tasks');
              setEditing(false);
            }}
          />
          <Txt variant="caption" tone="subtle">
            Changes apply to future tasks. Tasks already created stay as they are.
          </Txt>
        </>
      ) : null}
      {!editing && recent.data?.length ? (
        <View>
          <SectionTitle title="Recent tasks" />
          {recent.data.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </View>
      ) : null}
      {guard.dialog}
      <ConfirmDialog
        visible={confirmStop}
        title="Stop repeating?"
        body="No more tasks will be created. Tasks already created stay as they are."
        confirmLabel="Stop repeating"
        destructive
        onClose={() => {
          setConfirmStop(false);
          setStopWith(null);
        }}
        onConfirm={async () => {
          if (stopWith) await m.update.mutateAsync({ input: stopWith });
          await m.stop.mutateAsync();
          setEditing(false);
          toast('Repeating task stopped');
        }}
      />
    </Screen>
  );
}

/** Postgres returns intervals as "HH:MM:SS" or "N days HH:MM:SS". */
function intervalMs(v: string): number {
  const days = /(-?\d+) days?/.exec(v);
  const time = /(\d+):(\d+):(\d+)/.exec(v);
  return (Number(days?.[1] ?? 0) * 24 * 3600 + (time ? Number(time[1]) * 3600 + Number(time[2]) * 60 + Number(time[3]) : 0)) * 1000;
}

export default function SeriesRoute() {
  return (
    <RequirePermission perm="tasks.read">
      <SeriesScreen />
    </RequirePermission>
  );
}

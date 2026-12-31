import { useRouter } from 'expo-router';
import { AlertTriangle, Check, Clock, MessagesSquare, Repeat } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { Avatar, Badge, glassCard, Pressy, Txt, type BadgeTone } from '@/components/ui';
import { dueState, formatDue } from '@/lib/dates';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space } from '@/theme/tokens';

import { PRIORITY_LABEL, STATUS_LABEL, type TaskListItem, type TaskPriority, type TaskStatus } from './api';

export const STATUS_TONE: Record<TaskStatus, BadgeTone> = {
  todo: 'neutral',
  in_progress: 'warning',
  blocked: 'danger',
  in_review: 'info',
  completed: 'success',
};

export const PRIORITY_TONE: Record<TaskPriority, BadgeTone> = { low: 'neutral', normal: 'neutral', high: 'warning', urgent: 'danger' };

export function StatusBadge({ status }: { status: string }) {
  const s = status as TaskStatus;
  return <Badge label={STATUS_LABEL[s] ?? status} tone={STATUS_TONE[s] ?? 'neutral'} />;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const p = priority as TaskPriority;
  if (p === 'normal' || p === 'low') return null; // quiet by default
  return <Badge label={PRIORITY_LABEL[p]} tone={PRIORITY_TONE[p]} icon={p === 'urgent' ? AlertTriangle : undefined} />;
}

/** Due date with text + color (never color alone). */
export function DueLabel({ dueAt, completed }: { dueAt: string | null; completed: boolean }) {
  const { colors } = useTheme();
  if (!dueAt) return null;
  const state = dueState(dueAt, completed);
  const color = state === 'overdue' ? colors.danger : state === 'due_soon' ? colors.warning : colors.textSubtle;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <Clock size={13} color={color} strokeWidth={2.3} />
      <Txt variant="caption" numeric style={{ color }}>
        {state === 'overdue' ? 'Overdue · ' : ''}
        {formatDue(dueAt)}
      </Txt>
    </View>
  );
}

/** Task card (list views): chips → title → due/group row with assignee. */
export function TaskRow({ task, showAssignee = true }: { task: TaskListItem; showAssignee?: boolean }) {
  const router = useRouter();
  const { colors } = useTheme();
  const completed = task.status === 'completed';
  const others = task.co_assignees?.length ?? 0;
  const assignee = `${task.assignee?.display_name ?? 'Nobody yet'}${others ? ` +${others}` : ''}`;
  // A task with nobody on it always says so, even in My tasks.
  const showPerson = showAssignee || !task.assignee_id;
  const items = task.checklist ?? [];
  const doneItems = items.filter((i) => i.is_done).length;
  return (
    <Pressy
      onPress={() => router.push({ pathname: '/tasks/[taskId]', params: { taskId: task.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${task.title}, ${STATUS_LABEL[task.status as TaskStatus] ?? task.status}${task.due_at ? `, due ${formatDue(task.due_at)}` : ''}${showPerson ? `, ${assignee}` : ''}`}
      focusRadius={radius.surface}
      style={({ hovered, pressed }) => [
        styles.card,
        glassCard(colors),
        (hovered || pressed) && { backgroundColor: pressed ? colors.surfaceMuted : colors.surface },
      ]}
    >
      {/* Reminders-style status ring (decorative; the status is also in the badge and label). */}
      <View
        style={[
          styles.ring,
          completed ? { backgroundColor: colors.success, borderColor: colors.success } : { borderColor: colors.textSubtle },
        ]}
      >
        {completed ? <Check size={13} color={colors.surface} strokeWidth={3.2} /> : null}
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space.sm - 2 }}>
        <Txt variant="heading" numberOfLines={2} strike={completed} tone={completed ? 'subtle' : 'default'}>
          {task.title}
        </Txt>
        <View style={styles.chips}>
          <StatusBadge status={task.status} />
          <PriorityBadge priority={task.priority} />
          {task.source_message_id ? <Badge label="From chat" tone="info" icon={MessagesSquare} /> : null}
          {task.series_id ? <Badge label="Repeats" tone="neutral" icon={Repeat} /> : null}
        </View>
        {items.length ? (
          <View
            style={styles.progressRow}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`Checklist ${doneItems} of ${items.length} done`}
            accessibilityValue={{ min: 0, max: items.length, now: doneItems }}
          >
            <View style={[styles.track, { backgroundColor: colors.chartTrack }]}>
              <View
                style={{
                  width: `${(doneItems / items.length) * 100}%`,
                  height: '100%',
                  borderRadius: radius.pill,
                  backgroundColor: completed ? colors.success : colors.accent,
                }}
              />
            </View>
            <Txt variant="caption" tone="muted" numeric>
              {doneItems}/{items.length}
            </Txt>
          </View>
        ) : null}
        <View style={styles.meta}>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <DueLabel dueAt={task.due_at} completed={completed} />
            {task.grp?.name ? (
              <Txt variant="caption" tone="subtle" numberOfLines={1}>
                {task.grp.name}
              </Txt>
            ) : null}
          </View>
          {showPerson ? (
            <View style={styles.assignee}>
              <Txt variant="caption" tone="muted" numberOfLines={1} style={{ maxWidth: 140 }}>
                {assignee}
              </Txt>
              {task.assignee_id ? <Avatar name={assignee} path={task.assignee?.avatar_path} size={28} /> : null}
            </View>
          ) : null}
        </View>
      </View>
    </Pressy>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderRadius: radius.surface,
    padding: space.lg,
    gap: space.md,
    marginBottom: space.sm,
    ...curve,
  },
  ring: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  meta: { flexDirection: 'row', alignItems: 'flex-end', gap: space.md, marginTop: 2 },
  assignee: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: 2 },
  track: { flex: 1, height: 6, borderRadius: radius.pill, overflow: 'hidden' },
});

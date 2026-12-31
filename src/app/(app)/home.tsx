import { useRouter } from 'expo-router';
import { AlarmClock, AtSign, CheckCircle2, Hash, Lock, Plus, Stamp, TriangleAlert, type LucideIcon } from 'lucide-react-native';
import { StyleSheet, View } from 'react-native';

import { TopActions } from '@/components/AppShell';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  PageHeader,
  Pressy,
  Screen,
  SectionTitle,
  Txt,
} from '@/components/ui';
import { BarChart, SegmentBar } from '@/components/ui/Chart';
import { useAppLock } from '@/features/applock/AppLock';
import { useReviewQueue } from '@/features/approvals/api';
import { DoNotDisturbNotice } from '@/features/availability/availability';
import { useGroups } from '@/features/chat/api';
import { PushCard } from '@/features/notifications/PushCard';
import { STATUS_LABEL, useDatedTasks, useTaskList } from '@/features/tasks/api';
import { attentionSummary, useMyWeekStats } from '@/features/tasks/stats';
import { TaskRow } from '@/features/tasks/components';
import { dueState, formatLongDay, formatRelative } from '@/lib/dates';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { curve, radius, space } from '@/theme/tokens';

function greeting(d = new Date()) {
  const h = d.getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Home() {
  const account = useAccount();
  const { can } = useAuth();
  const { lockNow } = useAppLock();
  const canTasks = can('tasks.read');
  const canChat = can('chat.read');
  const canReview = can('approvals.read');
  const name = account.profile?.display_name?.split(' ')[0];

  return (
    <Screen
      header={
        <PageHeader
          eyebrow={formatLongDay(new Date())}
          title={name ? `${greeting()}, ${name}` : greeting()}
          actions={
            <>
              <IconButton icon={Lock} label="Lock Daymark" variant="surface" onPress={lockNow} />
              <TopActions />
            </>
          }
        />
      }
    >
      <DoNotDisturbNotice />
      <PushCard />
      {canTasks || canReview ? (
        <View style={styles.summaryRow}>
          <View style={styles.summaryCol}>
            <TodayCard userId={account.userId} canTasks={canTasks} canReview={canReview} canCreate={can('tasks.create')} />
          </View>
          {canTasks ? (
            <View style={styles.summaryCol}>
              <WeekCard userId={account.userId} />
            </View>
          ) : null}
        </View>
      ) : null}
      {/* Work waiting on me first, then my own tasks. */}
      {canReview ? <Reviews userId={account.userId} /> : null}
      {canTasks ? <MyTasks userId={account.userId} canCreate={can('tasks.create')} /> : null}
      {canChat ? <Unread /> : null}
      {!canTasks && !canChat && !canReview ? (
        <EmptyState
          title="Nothing to show yet"
          body="Your administrator decides what you can use. Once they give you access, your chats and tasks will appear here."
        />
      ) : null}
    </Screen>
  );
}

/** Widget-style tile: tinted symbol, big rounded number, small label. */
function Stat({
  icon: Icon,
  label,
  value,
  tone,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  value: number | null;
  tone: 'danger' | 'warning' | 'info';
  onPress: () => void;
}) {
  const { colors } = useTheme();
  const c = {
    danger: { fg: colors.danger, bg: colors.dangerSurface },
    warning: { fg: colors.warning, bg: colors.warningSurface },
    info: { fg: colors.info, bg: colors.infoSurface },
  }[tone];
  const quiet = value === 0;
  return (
    <Pressy
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ?? 'loading'}`}
      focusRadius={radius.surface}
      style={({ hovered }) => [styles.stat, { backgroundColor: hovered ? colors.surfaceRaised : colors.fill }]}
    >
      <View style={[styles.statIcon, { backgroundColor: quiet ? colors.surfaceRaised : c.bg }]}>
        <Icon size={16} color={quiet ? colors.textSubtle : c.fg} strokeWidth={2.3} />
      </View>
      <Txt variant="display" numeric style={{ color: quiet ? colors.text : c.fg }}>
        {value === null ? '–' : value}
      </Txt>
      <Txt variant="caption" tone="muted" numberOfLines={1}>
        {label}
      </Txt>
    </Pressy>
  );
}

function TodayCard({
  userId,
  canTasks,
  canReview,
  canCreate,
}: {
  userId: string;
  canTasks: boolean;
  canReview: boolean;
  canCreate: boolean;
}) {
  const router = useRouter();
  const dated = useDatedTasks(userId, 'mine');
  const reviews = useReviewQueue(userId, canReview);
  const tasks = dated.data ?? [];
  const tasksFailed = canTasks && dated.isError;
  const reviewsFailed = canReview && reviews.isError;
  const overdue = dated.isLoading || tasksFailed ? null : tasks.filter((t) => dueState(t.due_at, false) === 'overdue').length;
  const soon = dated.isLoading || tasksFailed ? null : tasks.filter((t) => dueState(t.due_at, false) === 'due_soon').length;
  const toReview = reviews.isLoading || reviewsFailed ? null : (reviews.data?.length ?? 0);
  const failed = tasksFailed || reviewsFailed;
  const summary = attentionSummary((overdue ?? 0) + (soon ?? 0) + (toReview ?? 0), failed);
  return (
    <Card style={{ gap: space.lg, flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, flexWrap: 'wrap' }}>
        <View style={{ flex: 1, minWidth: 180 }}>
          <Txt variant="title">{summary.title}</Txt>
          <Txt variant="bodySmall" tone="subtle">
            {summary.subtitle}
          </Txt>
        </View>
        {failed ? (
          <Button
            label="Try again"
            variant="secondary"
            size="sm"
            onPress={() => {
              void dated.refetch();
              void reviews.refetch();
            }}
          />
        ) : null}
        {canCreate ? <Button label="New task" icon={Plus} size="sm" onPress={() => router.push('/tasks/create')} /> : null}
      </View>
      <View style={styles.stats}>
        {canTasks ? (
          <Stat
            icon={TriangleAlert}
            label="Overdue"
            value={overdue}
            tone="danger"
            onPress={() => router.push({ pathname: '/tasks', params: { view: 'mine', due: 'overdue' } })}
          />
        ) : null}
        {canTasks ? (
          <Stat
            icon={AlarmClock}
            label="Due soon"
            value={soon}
            tone="warning"
            onPress={() => router.push({ pathname: '/tasks', params: { view: 'mine', due: 'soon' } })}
          />
        ) : null}
        {canReview ? (
          <Stat
            icon={Stamp}
            label="To approve"
            value={toReview}
            tone="info"
            onPress={() => router.push({ pathname: '/tasks', params: { view: 'approval' } })}
          />
        ) : null}
      </View>
    </Card>
  );
}

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

function WeekCard({ userId }: { userId: string }) {
  const { colors } = useTheme();
  const q = useMyWeekStats(userId);
  const s = q.data;
  return (
    <Card style={{ gap: space.lg, flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt variant="heading">Your week</Txt>
          <Txt variant="caption" tone="subtle">
            Tasks assigned to you that are due this week
          </Txt>
        </View>
        {s ? (
          s.overdue ? (
            <Badge label={`${s.overdue} overdue`} tone="danger" icon={TriangleAlert} />
          ) : (
            <Badge label="On track" tone="success" icon={CheckCircle2} />
          )
        ) : null}
      </View>
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : s ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
            <Txt variant="hero" numeric>
              {s.completionPct === null ? '—' : `${s.completionPct}%`}
            </Txt>
            <Txt variant="bodySmall" tone="subtle" style={{ flex: 1 }}>
              {s.dueThisWeek ? `${s.doneThisWeek} of ${s.dueThisWeek} done` : 'Nothing due this week'}
            </Txt>
          </View>
          <View style={{ gap: space.xs }}>
            <Txt variant="label" tone="muted">
              Done per day
            </Txt>
            <BarChart
              height={110}
              summary={`Tasks you completed in the last 7 days: ${s.completedByDay.map((d) => `${DAY.format(d.date)} ${d.count}`).join(', ')}`}
              data={s.completedByDay.map((d, i) => ({
                key: d.date.toISOString(),
                label: i === 6 ? 'Today' : DAY.format(d.date),
                value: d.count,
                highlight: i === 6,
              }))}
            />
          </View>
          <View style={{ gap: space.xs }}>
            <Txt variant="label" tone="muted">
              Open by status
            </Txt>
            <SegmentBar
              summary={`Open tasks: ${s.open.todo} to do, ${s.open.in_progress} in progress, ${s.open.blocked} blocked, ${s.open.in_review} in review`}
              data={[
                { key: 'todo', label: STATUS_LABEL.todo, value: s.open.todo, color: colors.textSubtle },
                { key: 'in_progress', label: STATUS_LABEL.in_progress, value: s.open.in_progress, color: colors.warning },
                { key: 'blocked', label: STATUS_LABEL.blocked, value: s.open.blocked, color: colors.danger },
                { key: 'in_review', label: STATUS_LABEL.in_review, value: s.open.in_review, color: colors.info },
              ]}
            />
          </View>
        </>
      ) : null}
    </Card>
  );
}

function MyTasks({ userId, canCreate }: { userId: string; canCreate: boolean }) {
  const router = useRouter();
  const q = useTaskList(userId, { view: 'mine', search: '', status: 'all', priority: 'all', sort: 'due', due: 'all' });
  const items = q.data?.pages.flat().slice(0, 5) ?? [];
  return (
    <View>
      <SectionTitle title="My tasks" action={<Button label="View all" variant="ghost" size="sm" onPress={() => router.push('/tasks')} />} />
      {q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : items.length ? (
        items.map((t) => <TaskRow key={t.id} task={t} showAssignee={false} />)
      ) : (
        <Card>
          <EmptyState
            icon={CheckCircle2}
            title="Nothing assigned to you"
            body="Tasks assigned to you will show up here."
            action={canCreate ? { label: 'Create a task', onPress: () => router.push('/tasks/create') } : undefined}
          />
        </Card>
      )}
    </View>
  );
}

function Reviews({ userId }: { userId: string }) {
  const router = useRouter();
  const q = useReviewQueue(userId);
  const items = q.data ?? [];
  if (q.isLoading || q.error || !items.length) return null; // section only when there is work
  return (
    <View>
      <SectionTitle
        title="Waiting for your approval"
        action={
          <Button
            label="View all"
            variant="ghost"
            size="sm"
            onPress={() => router.push({ pathname: '/tasks', params: { view: 'approval' } })}
          />
        }
      />
      <Card list>
        {items.slice(0, 3).map((t) => (
          <ListRow
            key={t.id}
            icon={Stamp}
            title={t.title}
            subtitle={`From ${t.assignee?.display_name ?? 'someone'}${t.grp?.name ? ` · ${t.grp.name}` : ''}`}
            onPress={() => router.push({ pathname: '/tasks/[taskId]', params: { taskId: t.id } })}
            chevron
          />
        ))}
      </Card>
    </View>
  );
}

function Unread() {
  const router = useRouter();
  const q = useGroups();
  const items = (q.data ?? []).filter((g) => g.has_mention || g.unread_count > 0).slice(0, 4);
  if (!items.length) return null;
  return (
    <View>
      <SectionTitle
        title="Unread chats"
        action={<Button label="Chats" variant="ghost" size="sm" onPress={() => router.push('/chats')} />}
      />
      <Card list>
        {items.map((g) => (
          <ListRow
            key={g.id}
            icon={g.has_mention ? AtSign : Hash}
            title={g.name}
            emphasize
            subtitle={g.last_message_body ? `${g.last_message_author ?? ''}: ${g.last_message_body}` : undefined}
            trailing={
              <Txt variant="caption" tone="subtle" numeric>
                {g.last_message_at ? formatRelative(g.last_message_at) : ''}
              </Txt>
            }
            onPress={() => router.push({ pathname: '/chats/[groupId]', params: { groupId: g.id } })}
            accessibilityLabel={`${g.name}, ${g.unread_count} unread${g.has_mention ? ', mentions you' : ''}`}
          />
        ))}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  summaryRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.lg },
  summaryCol: { flexGrow: 1, flexShrink: 1, flexBasis: 300, minWidth: 0 },
  stats: { flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' },
  stat: { flex: 1, minWidth: 96, borderRadius: 18, padding: space.md, gap: 2, ...curve },
  statIcon: { width: 30, height: 30, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', marginBottom: space.xs },
});

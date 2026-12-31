import { useLocalSearchParams, useRouter } from 'expo-router';
import { Check, CheckCircle2, ListFilter, Plus, Repeat } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { TopActions } from '@/components/AppShell';
import { RequirePermission } from '@/components/Guard';
import {
  Button,
  Card,
  ChipSelect,
  EmptyState,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  PageHeader,
  Screen,
  SearchField,
  Segmented,
  Sheet,
  Txt,
} from '@/components/ui';
import { isOrgAdmin } from '@/features/admin/members';
import { ReviewCard } from '@/features/approvals/ReviewCard';
import {
  PRIORITY_LABEL,
  STATUS_LABEL,
  TASK_PRIORITIES,
  TASK_STATUSES,
  useTaskList,
  useTaskSeriesList,
  type TaskDue,
  type TaskFilters,
  type TaskSort,
  type TaskView,
} from '@/features/tasks/api';
import { TaskRow } from '@/features/tasks/components';
import { repeatSummary, ruleFromSeries } from '@/features/tasks/recurrence';
import { formatDue } from '@/lib/dates';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { space } from '@/theme/tokens';

function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

const EMPTY: Record<TaskView, { title: string; body: string }> = {
  mine: { title: 'Nothing assigned to you', body: 'Tasks assigned to you will show up here.' },
  approval: { title: 'Nothing waiting for your approval', body: 'When someone asks you to approve their work, it shows up here.' },
  assigned: { title: 'No open tasks you assigned', body: 'Tasks you create for other people appear here.' },
  group: { title: 'No open chat tasks', body: 'Tasks in your chats appear here.' },
  completed: { title: 'Nothing done yet', body: 'Finished tasks are kept here.' },
  repeating: { title: 'No repeating tasks', body: 'When you create a task, choose Repeat to have it come back on a schedule.' },
  everyone: { title: 'No open tasks', body: "Everyone's open tasks appear here." },
};

// The two everyday views stay in view; the rest are one tap away, so nothing hides off-screen.
const EVERYDAY: TaskView[] = ['mine', 'approval'];
const MORE = 'more';
// Shown on the third option once chosen, short enough to fit beside the other two.
const SHORT: Partial<Record<TaskView, string>> = {
  assigned: 'By me',
  group: 'Chat tasks',
  completed: 'Done',
  repeating: 'Repeating',
  everyone: 'Everyone',
};

function TasksScreen() {
  const account = useAccount();
  const { can } = useAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ view?: string; due?: string }>();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<TaskFilters['status']>('all');
  const [priority, setPriority] = useState<TaskFilters['priority']>('all');
  const [sort, setSort] = useState<TaskSort>('due');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const debounced = useDebounced(search);

  const views: { value: TaskView; label: string }[] = [
    { value: 'mine', label: 'My tasks' },
    ...(can('approvals.read') ? [{ value: 'approval' as const, label: 'To approve' }] : []),
    ...(can('tasks.assign') ? [{ value: 'assigned' as const, label: 'Assigned by me' }] : []),
    { value: 'group', label: 'Chat tasks' },
    { value: 'completed', label: 'Done' },
    { value: 'repeating', label: 'Repeating' },
    ...(isOrgAdmin(account) ? [{ value: 'everyone' as const, label: "Everyone's tasks" }] : []),
  ];
  // The address holds the view, so it can be linked to and survives a refresh. Unknown or not-allowed values fall back.
  const current = views.find((v) => v.value === params.view) ?? views[0];
  const view = current.value;
  const due: TaskDue = params.due === 'overdue' || params.due === 'soon' ? params.due : 'all';
  const setView = (v: TaskView) => router.setParams({ view: v, due: undefined });
  const setDue = (d: TaskDue) => router.setParams({ due: d === 'all' ? undefined : d });
  const inMore = !EVERYDAY.includes(view);

  const q = useTaskList(account.userId, { view, search: debounced, status, priority, sort, due });
  const items = q.data?.pages.flat() ?? [];
  const repeating = useTaskSeriesList(view === 'repeating');
  const activeFilters = (status !== 'all' ? 1 : 0) + (priority !== 'all' ? 1 : 0) + (due !== 'all' ? 1 : 0);

  return (
    <Screen
      onRefresh={() => q.refetch()}
      refreshing={q.isRefetching && !q.isFetchingNextPage}
      header={
        <>
          <PageHeader
            title="Tasks"
            actions={
              <>
                {can('tasks.create') ? (
                  <Button label="New task" icon={Plus} size="sm" onPress={() => router.push('/tasks/create')} />
                ) : null}
                <TopActions />
              </>
            }
          />
          <View style={{ gap: space.md, paddingBottom: space.md }}>
            <Segmented<TaskView | typeof MORE>
              label="Task views"
              value={inMore ? MORE : view}
              onChange={(v) => (v === MORE ? setMoreOpen(true) : setView(v))}
              options={[
                ...views.filter((v) => EVERYDAY.includes(v.value)),
                { value: MORE, label: inMore ? `${SHORT[view] ?? current.label} ▾` : 'More views ▾' },
              ]}
            />
            {/* Repeating tasks are schedules, not a task list: search and filters don't apply. */}
            {view !== 'repeating' ? (
              <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <SearchField value={search} onChangeText={setSearch} placeholder="Search tasks" label="Search tasks" />
                </View>
                <IconButton
                  icon={ListFilter}
                  label={activeFilters ? `Filters and sort, ${activeFilters} active` : 'Filters and sort'}
                  badge={activeFilters || undefined}
                  badgeInLabel
                  onPress={() => setFiltersOpen(true)}
                  variant="surface"
                />
              </View>
            ) : null}
          </View>
        </>
      }
    >
      {view === 'repeating' ? (
        repeating.isLoading ? (
          <LoadingState />
        ) : repeating.error ? (
          <ErrorState error={repeating.error} onRetry={() => repeating.refetch()} />
        ) : !repeating.data?.length ? (
          <EmptyState icon={Repeat} title={EMPTY.repeating.title} body={EMPTY.repeating.body} />
        ) : (
          <Card list>
            {repeating.data.map((s) => (
              <ListRow
                key={s.id}
                icon={Repeat}
                title={s.title}
                subtitle={repeatSummary(ruleFromSeries(s), s.time_zone)}
                meta={
                  <Txt variant="caption" tone="subtle">
                    Next: {s.next_run_at ? formatDue(s.next_run_at) : '—'}
                    {s.grp?.name ? ` · ${s.grp.name}` : ''}
                  </Txt>
                }
                onPress={() => router.push({ pathname: '/tasks/series/[seriesId]', params: { seriesId: s.id } })}
                chevron
              />
            ))}
          </Card>
        )
      ) : q.isLoading ? (
        <LoadingState />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={debounced || activeFilters ? 'No matching tasks' : EMPTY[view].title}
          body={debounced || activeFilters ? 'Try a different search or clear filters.' : EMPTY[view].body}
        />
      ) : (
        <View>
          {items.map((t) =>
            view === 'approval' ? (
              <ReviewCard key={t.id} task={t} onOpen={() => router.push({ pathname: '/tasks/[taskId]', params: { taskId: t.id } })} />
            ) : (
              <TaskRow key={t.id} task={t} showAssignee={view !== 'mine'} />
            ),
          )}
          {q.hasNextPage ? (
            <Button
              label="Load more"
              variant="secondary"
              onPress={() => q.fetchNextPage()}
              loading={q.isFetchingNextPage}
              style={{ marginTop: space.lg }}
            />
          ) : null}
        </View>
      )}

      <Sheet visible={moreOpen} onClose={() => setMoreOpen(false)} title="More views">
        <View>
          {views
            .filter((v) => !EVERYDAY.includes(v.value))
            .map((v) => (
              <ListRow
                key={v.value}
                title={v.label}
                selected={v.value === view}
                trailing={v.value === view ? <Check size={18} /> : null}
                onPress={() => {
                  setView(v.value);
                  setMoreOpen(false);
                }}
              />
            ))}
        </View>
      </Sheet>

      <Sheet
        visible={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        title="Filter and sort"
        footer={
          <>
            <Button
              label="Clear"
              variant="ghost"
              onPress={() => {
                setStatus('all');
                setPriority('all');
                setSort('due');
                setDue('all');
              }}
            />
            <Button label="Done" onPress={() => setFiltersOpen(false)} />
          </>
        }
      >
        {view !== 'completed' && view !== 'approval' ? (
          <ChipSelect
            label="Status"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: 'Any' },
              ...TASK_STATUSES.filter((s) => s !== 'completed').map((s) => ({ value: s, label: STATUS_LABEL[s] })),
            ]}
          />
        ) : null}
        {view !== 'completed' ? (
          <ChipSelect<TaskDue>
            label="Due"
            value={due}
            onChange={setDue}
            options={[
              { value: 'all', label: 'Any time' },
              { value: 'overdue', label: 'Overdue' },
              { value: 'soon', label: 'Due soon' },
            ]}
          />
        ) : null}
        <ChipSelect
          label="Priority"
          value={priority}
          onChange={setPriority}
          options={[{ value: 'all', label: 'Any' }, ...TASK_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] }))]}
        />
        {view !== 'completed' ? (
          <ChipSelect
            label="Sort by"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'due', label: 'Due date' },
              { value: 'priority', label: 'Priority' },
              { value: 'updated', label: 'Recently updated' },
            ]}
          />
        ) : null}
      </Sheet>
    </Screen>
  );
}

export default function TasksRoute() {
  return (
    <RequirePermission perm="tasks.read">
      <TasksScreen />
    </RequirePermission>
  );
}

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryData } from '@supabase/supabase-js';

import { unwrap } from '@/lib/errors';
import { db, type DB } from '@/lib/supabase';
import type { TablesUpdate } from '@/types/database';

import { scheduleArgs, type RepeatRule } from './recurrence';

// Every query below is filtered by RLS on the server; the .eq() filters only
// choose a view. Nothing relies on client-side filtering of a broad dataset.

export const TASK_STATUSES = ['todo', 'in_progress', 'blocked', 'in_review', 'completed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const STATUS_LABEL: Record<TaskStatus, string> = {
  todo: 'To do',
  in_progress: 'In progress',
  blocked: 'Blocked',
  in_review: 'Waiting for approval',
  completed: 'Done',
};
export const PRIORITY_LABEL: Record<TaskPriority, string> = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };

const LIST_SELECT =
  'id, title, status, priority, due_at, completed_at, updated_at, group_id, assignee_id, co_assignees, series_id, created_by, reviewer_id, source_message_id, assignee:profiles!tasks_assignee_id_fkey(display_name, avatar_path), grp:groups(name), checklist:task_checklist_items(is_done)';

const listQuery = (c: DB) => c.from('tasks').select(LIST_SELECT);
export type TaskListItem = QueryData<ReturnType<typeof listQuery>>[number];

export type TaskView = 'mine' | 'approval' | 'assigned' | 'group' | 'completed' | 'repeating' | 'everyone';

/** assignee_id (the lead) or one of the co-assignees. */
const assignedTo = (userId: string) => `assignee_id.eq.${userId},co_assignees.cs.{${userId}}`;
/** My tasks: assigned to me, plus private tasks I made with nobody on them, which no other list shows. */
export const myTasksFilter = (userId: string) => `${assignedTo(userId)},and(created_by.eq.${userId},assignee_id.is.null,group_id.is.null)`;
export type TaskSort = 'due' | 'priority' | 'updated';
export type TaskDue = 'all' | 'overdue' | 'soon';
export type TaskFilters = {
  view: TaskView;
  search: string;
  status: TaskStatus | 'all';
  priority: TaskPriority | 'all';
  sort: TaskSort;
  due: TaskDue;
};

const PAGE = 30;

export function useTaskList(userId: string, f: TaskFilters) {
  return useInfiniteQuery({
    queryKey: ['tasks', 'list', userId, f],
    enabled: f.view !== 'repeating',
    initialPageParam: 0,
    getNextPageParam: (last: TaskListItem[], all) => (last.length === PAGE ? all.length * PAGE : undefined),
    queryFn: async ({ pageParam }) => {
      let q = listQuery(db());
      if (f.view === 'mine') q = q.or(myTasksFilter(userId)).neq('status', 'completed');
      // Same rows as the Approvals queue (RLS already limits what's visible).
      if (f.view === 'approval') q = q.eq('reviewer_id', userId).eq('status', 'in_review');
      if (f.view === 'assigned') q = q.eq('created_by', userId).neq('assignee_id', userId).neq('status', 'completed');
      if (f.view === 'group') {
        // Administrators can view every task, but this list stays "my chats".
        const mine = unwrap(await db().from('group_members').select('group_id').eq('user_id', userId));
        q = q
          .in(
            'group_id',
            mine.map((m) => m.group_id),
          )
          .neq('status', 'completed');
      }
      if (f.view === 'everyone') q = q.neq('status', 'completed');
      if (f.view === 'completed') q = q.eq('status', 'completed');
      if (f.status !== 'all' && f.view !== 'completed' && f.view !== 'approval') q = q.eq('status', f.status);
      if (f.priority !== 'all') q = q.eq('priority', f.priority);
      // Same windows as dueState, so Home's counts match these lists.
      const now = Date.now();
      if (f.due === 'overdue') q = q.lt('due_at', new Date(now).toISOString());
      if (f.due === 'soon') q = q.gte('due_at', new Date(now).toISOString()).lte('due_at', new Date(now + 48 * 3600_000).toISOString());
      const s = f.search.trim();
      // PostgREST parameterizes this; we only escape LIKE wildcards.
      if (s) q = q.ilike('title', `%${s.replace(/[%_\\]/g, (m) => `\\${m}`)}%`);
      if (f.view === 'completed') q = q.order('completed_at', { ascending: false });
      else if (f.sort === 'due') q = q.order('due_at', { ascending: true, nullsFirst: false }).order('priority_rank');
      else if (f.sort === 'priority') q = q.order('priority_rank').order('due_at', { ascending: true, nullsFirst: false });
      else q = q.order('updated_at', { ascending: false });
      return unwrap(await q.order('id').range(pageParam, pageParam + PAGE - 1));
    },
  });
}

/** Open tasks with a due date (Home, Calendar). */
export function useDatedTasks(userId: string, scope: 'mine' | 'all') {
  return useQuery({
    queryKey: ['tasks', 'dated', userId, scope],
    queryFn: async () => {
      let q = listQuery(db()).not('due_at', 'is', null).neq('status', 'completed');
      if (scope === 'mine') q = q.or(myTasksFilter(userId));
      return unwrap(await q.order('due_at').limit(300));
    },
  });
}

const DETAIL_SELECT =
  '*, assignee:profiles!tasks_assignee_id_fkey(display_name, avatar_path), creator:profiles!tasks_created_by_fkey(display_name, avatar_path), reviewer:profiles!tasks_reviewer_id_fkey(display_name, avatar_path), series:task_series(id, frequency, weekdays, month_day, start_at, time_zone, end_type, end_date, end_count, next_run_at, stopped_at), grp:groups(id, name), source:messages(id, body, created_at, group_id, author:profiles!messages_author_id_fkey(display_name, avatar_path))';
const detailQuery = (c: DB, id: string) => c.from('tasks').select(DETAIL_SELECT).eq('id', id).maybeSingle();
export type TaskDetail = NonNullable<QueryData<ReturnType<typeof detailQuery>>>;

export function useTask(id: string, enabled = true) {
  return useQuery({
    queryKey: ['tasks', 'detail', id],
    enabled: enabled && !!id,
    queryFn: async () => unwrap(await detailQuery(db(), id)),
  });
}

/** Administrators can open every task; this says whether they can also act on it. The database decides either way. */
export function useCanActOnTask(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['tasks', 'can-act', id],
    enabled,
    queryFn: async () => unwrap(await db().rpc('can_read_task', { tid: id })),
  });
}

export function useTaskExtras(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['tasks', 'extras', id],
    enabled,
    queryFn: async () => {
      const c = db();
      const [checklist, comments, reviews] = await Promise.all([
        c
          .from('task_checklist_items')
          .select('id, title, is_done, position')
          .eq('task_id', id)
          .order('position')
          .order('created_at')
          .then(unwrap),
        c
          .from('task_comments')
          .select('id, body, created_at, author:profiles!task_comments_author_id_fkey(display_name, avatar_path)')
          .eq('task_id', id)
          .order('created_at')
          .limit(200)
          .then(unwrap),
        c
          .from('task_reviews')
          .select('id, action, comment, created_at, actor:profiles!task_reviews_actor_id_fkey(display_name, avatar_path)')
          .eq('task_id', id)
          .order('created_at')
          .then(unwrap),
      ]);
      return { checklist, comments, reviews };
    },
  });
}

/** Names and photos of the people on a task beyond its lead. */
export function useTaskPeople(ids: string[]) {
  return useQuery({
    queryKey: ['tasks', 'people', ids],
    enabled: ids.length > 0,
    queryFn: async () => unwrap(await db().from('profiles').select('id, display_name, avatar_path').in('id', ids)),
  });
}

export function useTaskSeriesList(enabled: boolean) {
  return useQuery({
    queryKey: ['tasks', 'series'],
    enabled,
    queryFn: async () =>
      unwrap(await db().from('task_series').select('*, grp:groups(name)').not('next_run_at', 'is', null).order('next_run_at')),
  });
}

export function useTaskSeries(id: string) {
  return useQuery({
    queryKey: ['tasks', 'series', id],
    enabled: !!id,
    queryFn: async () => unwrap(await db().from('task_series').select('*').eq('id', id).maybeSingle()),
  });
}

/** The tasks a repeating task has made, newest first. RLS applies. */
export function useSeriesTasks(id: string) {
  return useQuery({
    queryKey: ['tasks', 'series', id, 'made'],
    enabled: !!id,
    queryFn: async () => unwrap(await listQuery(db()).eq('series_id', id).order('occurrence_at', { ascending: false }).limit(5)),
  });
}

export function useSeriesMutations(id?: string) {
  const invalidate = useInvalidateTasks();
  const people = (input: Pick<TaskInput, 'assignee_id' | 'co_assignees'>) =>
    [input.assignee_id, ...input.co_assignees].filter((p): p is string => !!p);
  return {
    create: useMutation({
      mutationFn: async ({ input, rule }: { input: TaskInput; rule: RepeatRule }) =>
        unwrap(
          await db().rpc('create_task_series', {
            p_title: input.title,
            p_description: input.description,
            p_priority: input.priority,
            p_group_id: input.group_id,
            p_people: people(input),
            p_checklist: (input.checklist ?? []).map((c) => c.trim()).filter(Boolean),
            ...scheduleArgs(rule, input.due_at),
          }),
        ) as { series_id: string; task_id: string | null; next_run_at: string | null },
      onSuccess: invalidate,
    }),
    /** "This and future tasks". Pass a rule to change the schedule too. */
    update: useMutation({
      mutationFn: async ({ input, rule }: { input: TaskInput; rule?: RepeatRule }) =>
        unwrap(
          await db().rpc('update_task_series', {
            p_series: id as string,
            p_title: input.title,
            p_description: input.description,
            p_priority: input.priority,
            p_people: people(input),
            ...(input.checklist ? { p_checklist: input.checklist.map((c) => c.trim()).filter(Boolean) } : null),
            ...(rule ? scheduleArgs(rule, input.due_at) : null),
          }),
        ),
      onSuccess: invalidate,
    }),
    stop: useMutation({
      mutationFn: async () => unwrap(await db().rpc('stop_task_series', { p_series: id as string })),
      onSuccess: invalidate,
    }),
  };
}

function useInvalidateTasks() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['tasks'] }),
      qc.invalidateQueries({ queryKey: ['approvals'] }),
      qc.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
}

export type TaskInput = {
  title: string;
  description: string;
  priority: TaskPriority;
  status: TaskStatus;
  due_at: string | null;
  assignee_id: string | null;
  co_assignees: string[];
  group_id: string | null;
  source_message_id?: string | null;
  checklist?: string[];
};

export function useCreateTask() {
  const invalidate = useInvalidateTasks();
  return useMutation({
    mutationFn: async ({ checklist = [], ...input }: TaskInput) => {
      // created_by / organization_id are derived server-side from the session.
      const task = unwrap(await db().from('tasks').insert(input).select('id').single());
      const items = checklist.map((t) => t.trim()).filter(Boolean);
      if (items.length) {
        unwrap(
          await db()
            .from('task_checklist_items')
            .insert(items.map((title, position) => ({ task_id: task.id, title, position }))),
        );
      }
      return task.id;
    },
    onSuccess: invalidate,
  });
}

export function useUpdateTask(id: string) {
  const invalidate = useInvalidateTasks();
  return useMutation({
    mutationFn: async (patch: TablesUpdate<'tasks'>) => unwrap(await db().from('tasks').update(patch).eq('id', id).select('id').single()),
    onSuccess: invalidate,
  });
}

export function useDeleteTask(id: string) {
  const invalidate = useInvalidateTasks();
  return useMutation({
    mutationFn: async () => {
      const rows = unwrap(await db().from('tasks').delete().eq('id', id).select('id'));
      if (!rows.length) throw new Error("You don't have permission to delete this task.");
    },
    onSuccess: invalidate,
  });
}

export function useChecklistMutations(taskId: string) {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: ['tasks', 'extras', taskId] });
  return {
    add: useMutation({
      mutationFn: async ({ title, position }: { title: string; position: number }) =>
        unwrap(await db().from('task_checklist_items').insert({ task_id: taskId, title: title.trim(), position })),
      onSuccess: done,
    }),
    toggle: useMutation({
      mutationFn: async ({ id, is_done }: { id: string; is_done: boolean }) =>
        unwrap(await db().from('task_checklist_items').update({ is_done }).eq('id', id).select('id').single()),
      onSuccess: done,
    }),
    remove: useMutation({
      mutationFn: async (id: string) => unwrap(await db().from('task_checklist_items').delete().eq('id', id)),
      onSuccess: done,
    }),
  };
}

export function useAddComment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: string) => unwrap(await db().from('task_comments').insert({ task_id: taskId, body: body.trim() })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['tasks', 'extras', taskId] }),
  });
}

export function useSubmitForReview(taskId: string) {
  const invalidate = useInvalidateTasks();
  return useMutation({
    mutationFn: async ({ reviewerId, note }: { reviewerId: string; note: string }) =>
      unwrap(await db().rpc('submit_task_for_review', { p_task_id: taskId, p_reviewer_id: reviewerId, p_note: note })),
    onSuccess: invalidate,
  });
}

export function useDecideReview(taskId: string) {
  const invalidate = useInvalidateTasks();
  return useMutation({
    mutationFn: async ({ decision, comment }: { decision: 'approved' | 'changes_requested'; comment: string }) =>
      unwrap(await db().rpc('decide_task_review', { p_task_id: taskId, p_decision: decision, p_comment: comment })),
    onSuccess: invalidate,
  });
}

/** People who can be picked as assignee: group members for group tasks, else colleagues. */
export function usePeople(groupId: string | null) {
  return useQuery({
    queryKey: ['people', groupId ?? 'org'],
    queryFn: async () => {
      if (groupId) {
        const rows = unwrap(
          await db()
            .from('group_members')
            .select('user_id, profile:profiles!group_members_user_id_fkey(display_name, avatar_path)')
            .eq('group_id', groupId),
        );
        return rows.map((r) => ({ id: r.user_id, name: r.profile?.display_name || 'Unnamed', avatar: r.profile?.avatar_path ?? null }));
      }
      const rows = unwrap(
        await db()
          .from('organization_members')
          .select('user_id, profile:profiles!organization_members_user_id_fkey(display_name, avatar_path)')
          .eq('status', 'active'),
      );
      return rows
        .map((r) => ({ id: r.user_id, name: r.profile?.display_name || 'Unnamed', avatar: r.profile?.avatar_path ?? null }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  });
}

/** Groups the caller belongs to (for the task form's group selector). */
export function useMyGroups() {
  return useQuery({
    queryKey: ['groups', 'mine-basic'],
    queryFn: async () => unwrap(await db().rpc('list_my_groups')).map((g) => ({ id: g.id, name: g.name })),
  });
}

import { useLocalSearchParams, useRouter } from 'expo-router';
import { CheckSquare, MessageSquareQuote, Repeat } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { NoAccess, RequirePermission } from '@/components/Guard';
import { Banner, Card, ErrorState, ListRow, LoadingState, PageHeader, Screen, Sheet, Txt, useToast } from '@/components/ui';
import { useMessage } from '@/features/chat/api';
import {
  useCreateTask,
  useSeriesMutations,
  useTask,
  useUpdateTask,
  type TaskInput,
  type TaskPriority,
  type TaskStatus,
} from '@/features/tasks/api';
import { NO_REPEAT } from '@/features/tasks/recurrence';
import { TaskForm, useDiscardGuard } from '@/features/tasks/TaskForm';
import { formatDue } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { useAccount } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';

/** /tasks/create            → new task
 *  /tasks/create?messageId=  → convert a chat message (prefilled, group locked)
 *  /tasks/create?taskId=     → edit */
function CreateTaskScreen() {
  const { messageId, taskId, groupId, due } = useLocalSearchParams<{
    messageId?: string;
    taskId?: string;
    groupId?: string;
    due?: string;
  }>();
  const account = useAccount();
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const message = useMessage(messageId);
  const existing = useTask(taskId ?? '', !!taskId);
  const create = useCreateTask();
  const update = useUpdateTask(taskId ?? '');
  const series = useSeriesMutations(existing.data?.series_id ?? undefined);
  const [pendingEdit, setPendingEdit] = useState<TaskInput | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/tasks'));
  const guard = useDiscardGuard(back);

  const isEdit = !!taskId;
  if ((messageId && message.isLoading) || (isEdit && existing.isLoading)) return <LoadingState />;
  if (message.error) return <ErrorState error={message.error} onRetry={() => message.refetch()} />;
  if (existing.error && isEdit) return <ErrorState error={existing.error} onRetry={() => existing.refetch()} />;
  if ((messageId && !message.data) || (isEdit && !existing.data)) return <NoAccess what={isEdit ? 'task' : 'message'} />;

  const msg = message.data;
  const t = existing.data;
  const initial: TaskInput = t
    ? {
        title: t.title,
        description: t.description,
        priority: t.priority as TaskPriority,
        status: t.status as TaskStatus,
        due_at: t.due_at,
        assignee_id: t.assignee_id,
        co_assignees: t.co_assignees,
        group_id: t.group_id,
      }
    : {
        // Title from the first line of the message; the body itself is linked,
        // not copied, so the description starts empty.
        title: msg ? msg.body.split('\n')[0].slice(0, 120) : '',
        description: '',
        priority: 'normal',
        status: 'todo',
        due_at: due ?? null,
        assignee_id: account.userId,
        co_assignees: [],
        group_id: msg?.group_id ?? groupId ?? null,
        source_message_id: msg?.id ?? null,
      };

  const saveEdit = async (future: boolean) => {
    if (!pendingEdit) return;
    const { checklist: _c, source_message_id: _s, ...patch } = pendingEdit;
    setEditError(null);
    try {
      await update.mutateAsync(patch);
      if (future) await series.update.mutateAsync({ input: pendingEdit });
      setPendingEdit(null);
      toast('Changes saved');
      back();
    } catch (e) {
      setEditError(errorMessage(e));
    }
  };

  return (
    <Screen
      maxWidth={640}
      header={
        <PageHeader title={isEdit ? 'Edit task' : msg ? 'Task from a chat message' : 'New task'} back="/tasks" onBack={guard.attempt} />
      }
    >
      {msg ? (
        <Card style={{ backgroundColor: colors.secondarySurface, borderColor: colors.secondarySurface }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <MessageSquareQuote size={16} color={colors.secondary} />
            <Txt variant="caption" tone="secondary">
              From a chat message · {msg.author?.display_name ?? 'Unknown'} · {formatDue(msg.created_at)}
            </Txt>
          </View>
          <Txt numberOfLines={6}>{msg.body}</Txt>
        </Card>
      ) : null}
      <TaskForm
        mode={isEdit ? 'edit' : 'create'}
        initial={initial}
        lockGroup={!!msg || !!t?.source_message_id}
        repeat={!isEdit && !msg ? NO_REPEAT : undefined}
        onCancel={guard.attempt}
        onDirtyChange={guard.setDirty}
        onSubmit={async (input, rule) => {
          if (isEdit) {
            const { checklist: _c, source_message_id: _s, ...patch } = input;
            // A task from an active series: ask how far the change goes.
            if (t?.series?.next_run_at) {
              setPendingEdit(input);
              return;
            }
            await update.mutateAsync(patch);
            toast('Changes saved');
            back();
          } else if (rule.frequency !== 'none') {
            const r = await series.create.mutateAsync({ input, rule });
            if (r.task_id) {
              toast('Repeating task created');
              router.replace({ pathname: '/tasks/[taskId]', params: { taskId: r.task_id } });
            } else {
              toast(r.next_run_at ? `Scheduled. The first one appears ${formatDue(r.next_run_at)}` : 'Scheduled');
              router.replace('/tasks');
            }
          } else {
            const id = await create.mutateAsync(input);
            toast('Task created');
            router.replace({ pathname: '/tasks/[taskId]', params: { taskId: id } });
          }
        }}
      />
      {guard.dialog}
      <Sheet visible={!!pendingEdit} onClose={() => setPendingEdit(null)} title="Save changes to">
        {editError ? <Banner message={editError} /> : null}
        <Card list>
          <ListRow
            icon={CheckSquare}
            title="This task only"
            subtitle="Other tasks from this repeat stay the same"
            onPress={() => void saveEdit(false)}
            chevron
          />
          <ListRow
            icon={Repeat}
            title="This and future tasks"
            subtitle="Tasks already created stay the same"
            onPress={() => void saveEdit(true)}
            chevron
          />
        </Card>
      </Sheet>
    </Screen>
  );
}

export default function CreateTaskRoute() {
  return (
    <RequirePermission perm="tasks.read">
      <CreateTaskScreen />
    </RequirePermission>
  );
}

import { useLocalSearchParams, useRouter } from 'expo-router';
import { ArrowRightLeft, Check, CheckCircle2, MessagesSquare, Pencil, Play, Plus, RotateCcw, Send, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { NoAccess } from '@/components/Guard';
import {
  Avatar,
  Banner,
  Button,
  Card,
  Checkbox,
  ConfirmDialog,
  ErrorState,
  IconButton,
  ListRow,
  LoadingState,
  PageHeader,
  Pressy,
  Screen,
  SectionTitle,
  Sheet,
  TextField,
  Txt,
  useLayout,
  useToast,
} from '@/components/ui';
import { PickerField } from '@/components/ui/Picker';
import { isOrgAdmin } from '@/features/admin/members';
import { useReviewerCandidates } from '@/features/approvals/api';
import {
  STATUS_LABEL,
  useAddComment,
  useCanActOnTask,
  useChecklistMutations,
  useDecideReview,
  useDeleteTask,
  useSubmitForReview,
  useTask,
  useTaskExtras,
  useTaskPeople,
  useUpdateTask,
  type TaskDetail,
  type TaskStatus,
} from '@/features/tasks/api';
import { RequestChangesSheet } from '@/features/approvals/RequestChangesSheet';
import { DueLabel, PriorityBadge, StatusBadge } from '@/features/tasks/components';
import { repeatSummary, ruleFromSeries } from '@/features/tasks/recurrence';
import { moveLabel, NEXT_LABEL, taskAbilities } from '@/features/tasks/rules';
import { formatDue, formatRelative } from '@/lib/dates';
import { errorMessage } from '@/lib/errors';
import { useAccount, useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/theme/ThemeProvider';
import { radius, space } from '@/theme/tokens';

export default function TaskDetailRoute() {
  const { taskId } = useLocalSearchParams<{ taskId: string }>();
  const q = useTask(taskId);
  if (q.isLoading) return <LoadingState />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => q.refetch()} />;
  // RLS returns nothing for forbidden tasks → same neutral page as "not found".
  if (!q.data) return <NoAccess what="task" />;
  return <TaskDetailScreen task={q.data} />;
}

function TaskDetailScreen({ task }: { task: TaskDetail }) {
  const account = useAccount();
  const { can } = useAuth();
  const router = useRouter();
  const { isDesktop } = useLayout();
  const { colors } = useTheme();
  const extras = useTaskExtras(task.id, true);
  const coPeople = useTaskPeople(task.co_assignees);
  const update = useUpdateTask(task.id);
  const del = useDeleteTask(task.id);
  const toast = useToast();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const [statusOpen, setStatusOpen] = useState(false);

  const me = account.userId;
  const scope = task.group_id;
  const personal = scope === null;
  const status = task.status as TaskStatus;
  const completed = status === 'completed';
  // Administrators can open every task; until we know they can also act on it, offer nothing.
  const orgAdmin = isOrgAdmin(account);
  const canAct = useCanActOnTask(task.id, orgAdmin);
  const viewOnly = orgAdmin && canAct.data !== true;
  const checkingAccess = orgAdmin && !canAct.isFetched;
  // Shared rules mirroring tasks_before_write / submit_task_for_review; the database has the final say.
  const a = taskAbilities(
    me,
    can,
    {
      status,
      createdBy: task.created_by,
      assigneeId: task.assignee_id,
      coAssignees: task.co_assignees,
      reviewerId: task.reviewer_id,
      groupId: scope,
    },
    task.reviewer?.display_name,
    viewOnly,
  );

  const run = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError(errorMessage(e));
    }
  };
  const setStatus = (s: TaskStatus) =>
    run(async () => {
      await update.mutateAsync({ status: s });
      toast(s === 'completed' ? 'Marked done' : s === 'todo' && completed ? 'Task reopened' : `Moved to ${STATUS_LABEL[s]}`);
    });

  const facts = (
    <Card>
      <Fact
        label="Who's doing it"
        value={task.assignee?.display_name ?? 'Nobody yet'}
        person={!!task.assignee}
        avatar={task.assignee?.avatar_path}
      />
      {(coPeople.data ?? []).map((p) => (
        <Fact key={p.id} label="Also doing it" value={p.display_name} person avatar={p.avatar_path} />
      ))}
      {task.series ? (
        <View style={{ gap: 4 }}>
          <Txt variant="caption" tone="subtle">
            Repeating task
          </Txt>
          <Txt variant="bodySmall">
            {task.series.next_run_at
              ? repeatSummary(ruleFromSeries(task.series), task.series.time_zone)
              : 'This task has stopped repeating.'}
          </Txt>
          {a.isManager ? (
            <Button
              label="Manage or stop"
              variant="ghost"
              size="sm"
              style={{ alignSelf: 'flex-start' }}
              onPress={() => router.push({ pathname: '/tasks/series/[seriesId]', params: { seriesId: task.series!.id } })}
            />
          ) : null}
        </View>
      ) : null}
      <Fact label="Created by" value={task.creator?.display_name ?? 'Unknown'} person avatar={task.creator?.avatar_path} />
      {task.reviewer ? <Fact label="Approver" value={task.reviewer.display_name} person avatar={task.reviewer.avatar_path} /> : null}
      <View style={{ gap: 4 }}>
        <Txt variant="caption" tone="subtle">
          Due
        </Txt>
        {task.due_at ? <DueLabel dueAt={task.due_at} completed={completed} /> : <Txt variant="bodySmall">No due date</Txt>}
      </View>
      {task.completed_at ? <Fact label="Done on" value={formatDue(task.completed_at)} /> : null}
      <Fact label="Updated" value={formatRelative(task.updated_at)} />
    </Card>
  );

  const main = (
    <View style={{ gap: space.lg }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <StatusBadge status={task.status} />
        <PriorityBadge priority={task.priority} />
        {task.grp ? (
          <Txt variant="caption" tone="subtle">
            {task.grp.name}
          </Txt>
        ) : null}
      </View>
      {task.description ? <Txt style={{ lineHeight: 24 }}>{task.description}</Txt> : null}
      {task.source ? (
        <Pressy
          onPress={() =>
            task.source && router.push({ pathname: '/chats/[groupId]', params: { groupId: task.source.group_id, message: task.source.id } })
          }
          accessibilityRole="link"
          accessibilityLabel="Open the source message in chat"
          style={({ hovered }) => [
            styles.source,
            { backgroundColor: hovered ? colors.secondarySurface : colors.surface, borderColor: colors.secondarySurface },
          ]}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <MessagesSquare size={14} color={colors.secondary} />
            <Txt variant="caption" tone="secondary">
              From a chat message · {task.source.author?.display_name ?? 'Unknown'} · {formatDue(task.source.created_at)}
            </Txt>
          </View>
          <Txt variant="bodySmall" tone="muted" numberOfLines={3}>
            “{task.source.body}”
          </Txt>
        </Pressy>
      ) : null}

      {actionError ? <Banner message={actionError} /> : null}
      {checkingAccess ? null : a.next.kind === 'approve' ? (
        <ApprovalCard task={task} />
      ) : (
        <NextStepBar
          abilities={a}
          pending={update.isPending}
          onStatus={setStatus}
          onAskApproval={() => setAskOpen(true)}
          onMore={() => setStatusOpen(true)}
        />
      )}
      {/* Phones: who/when sits right under the next step, before the long sections. */}
      {!isDesktop ? facts : null}
      <Checklist taskId={task.id} items={extras.data?.checklist} loading={extras.isLoading} editable={a.canEditChecklist && !completed} />
      <Comments taskId={task.id} items={extras.data?.comments} canComment={!viewOnly} />
      {extras.data?.reviews.length ? (
        <View>
          <SectionTitle title="Approval history" />
          {extras.data.reviews.map((r) => (
            <View key={r.id} style={[styles.history, { borderBottomColor: colors.borderSubtle }]}>
              <Txt variant="label">
                {r.actor?.display_name ?? 'Someone'}{' '}
                {r.action === 'submitted' ? 'asked for approval' : r.action === 'approved' ? 'approved' : 'sent it back'}
              </Txt>
              {r.comment ? (
                <Txt variant="bodySmall" tone="muted">
                  {r.comment}
                </Txt>
              ) : null}
              <Txt variant="caption" tone="subtle" numeric>
                {formatDue(r.created_at)}
              </Txt>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );

  return (
    <Screen
      maxWidth={isDesktop ? 1080 : 720}
      header={
        <PageHeader
          title={task.title}
          back="/tasks"
          actions={
            <>
              {a.isManager ? (
                <Button
                  label="Edit"
                  icon={Pencil}
                  size="sm"
                  variant="secondary"
                  accessibilityHint="Edit this task"
                  onPress={() => router.push({ pathname: '/tasks/create', params: { taskId: task.id } })}
                />
              ) : null}
              {can('tasks.delete', scope, personal) && !viewOnly ? (
                <IconButton icon={Trash2} label="Delete task" onPress={() => setConfirmDelete(true)} />
              ) : null}
            </>
          }
        />
      }
    >
      {isDesktop ? (
        <View style={{ flexDirection: 'row', gap: space.xl, alignItems: 'flex-start' }}>
          <View style={{ flex: 1, minWidth: 0 }}>{main}</View>
          <View style={{ width: 300 }}>{facts}</View>
        </View>
      ) : (
        main
      )}
      <ChangeStatusSheet
        visible={statusOpen}
        onClose={() => setStatusOpen(false)}
        statuses={a.otherStatuses}
        offerApproval={a.offerApproval}
        onStatus={(s) => {
          setStatusOpen(false);
          void setStatus(s);
        }}
        onAskApproval={() => {
          setStatusOpen(false);
          setAskOpen(true);
        }}
      />
      <AskApprovalSheet task={task} me={me} visible={askOpen} onClose={() => setAskOpen(false)} />
      <ConfirmDialog
        visible={confirmDelete}
        title="Delete this task?"
        body="The task, its checklist and comments will be permanently deleted. This can't be undone."
        confirmLabel="Delete task"
        destructive
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await del.mutateAsync();
          router.replace('/tasks');
        }}
      />
    </Screen>
  );
}

function Fact({ label, value, person, avatar }: { label: string; value: string; person?: boolean; avatar?: string | null }) {
  return (
    <View style={{ gap: 4 }}>
      <Txt variant="caption" tone="subtle">
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {person ? <Avatar name={value} path={avatar} size={24} /> : null}
        <Txt variant="bodySmall" style={{ flexShrink: 1 }}>
          {value}
        </Txt>
      </View>
    </View>
  );
}

type Abilities = ReturnType<typeof taskAbilities>;

/** The one obvious next step, plus "Change status" for every other allowed move. */
function NextStepBar({
  abilities: a,
  pending,
  onStatus,
  onAskApproval,
  onMore,
}: {
  abilities: Abilities;
  pending: boolean;
  onStatus: (s: TaskStatus) => void;
  onAskApproval: () => void;
  onMore: () => void;
}) {
  const more = a.otherStatuses.length > 0 || a.offerApproval;
  const k = a.next.kind;
  if (k === 'none' && !more && !a.reason) return null;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {k === 'start' ? <Button label={NEXT_LABEL.start} icon={Play} loading={pending} onPress={() => onStatus('in_progress')} /> : null}
        {k === 'complete' ? (
          <Button label={NEXT_LABEL.complete} icon={CheckCircle2} loading={pending} onPress={() => onStatus('completed')} />
        ) : null}
        {k === 'ask_approval' ? <Button label={NEXT_LABEL.ask_approval} icon={Send} onPress={onAskApproval} /> : null}
        {k === 'reopen' ? (
          <Button label={NEXT_LABEL.reopen} icon={RotateCcw} variant="secondary" loading={pending} onPress={() => onStatus('todo')} />
        ) : null}
        {more ? <Button label="Change status" icon={ArrowRightLeft} variant="secondary" disabled={pending} onPress={onMore} /> : null}
      </View>
      {a.reason ? (
        <Txt variant="bodySmall" tone="subtle">
          {a.reason}
        </Txt>
      ) : null}
    </View>
  );
}

function ChangeStatusSheet({
  visible,
  onClose,
  statuses,
  offerApproval,
  onStatus,
  onAskApproval,
}: {
  visible: boolean;
  onClose: () => void;
  statuses: TaskStatus[];
  offerApproval: boolean;
  onStatus: (s: TaskStatus) => void;
  onAskApproval: () => void;
}) {
  return (
    <Sheet visible={visible} onClose={onClose} title="Change status">
      <View>
        {statuses.map((s) => (
          <ListRow key={s} title={moveLabel(s)} leading={<StatusBadge status={s} />} onPress={() => onStatus(s)} />
        ))}
        {offerApproval ? (
          <ListRow icon={Send} title="Ask for approval" subtitle="Someone checks the work before it's done" onPress={onAskApproval} />
        ) : null}
      </View>
    </Sheet>
  );
}

/** Shown to the approver while a task waits for them. */
function ApprovalCard({ task }: { task: TaskDetail }) {
  const { colors } = useTheme();
  const toast = useToast();
  const decide = useDecideReview(task.id);
  const [changesOpen, setChangesOpen] = useState(false);
  const [comment, setComment] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Card style={{ borderColor: colors.secondary }}>
      <Txt variant="heading">Waiting for your approval</Txt>
      <Txt variant="bodySmall" tone="muted">
        Approving marks the task done. Sending it back returns it to {task.assignee?.display_name ?? 'the person doing it'} with your
        comment.
      </Txt>
      {error ? <Banner message={error} /> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Button
          label="Approve"
          icon={Check}
          loading={decide.isPending && decide.variables?.decision === 'approved'}
          disabled={decide.isPending}
          onPress={() =>
            decide
              .mutateAsync({ decision: 'approved', comment: '' })
              .then(() => toast('Approved'))
              .catch((e: unknown) => setError(errorMessage(e)))
          }
        />
        <Button label="Send back" variant="secondary" disabled={decide.isPending} onPress={() => setChangesOpen(true)} />
      </View>
      <RequestChangesSheet
        visible={changesOpen}
        onClose={() => setChangesOpen(false)}
        comment={comment}
        setComment={setComment}
        onSubmit={async () => {
          await decide.mutateAsync({ decision: 'changes_requested', comment });
          setComment('');
          toast('Sent back with your comment');
        }}
      />
    </Card>
  );
}

function AskApprovalSheet({ task, me, visible, onClose }: { task: TaskDetail; me: string; visible: boolean; onClose: () => void }) {
  const toast = useToast();
  const submit = useSubmitForReview(task.id);
  const reviewers = useReviewerCandidates(task.group_id);
  const [reviewer, setReviewer] = useState<string | null>(task.reviewer_id);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const options = (reviewers.data ?? []).filter((r) => r.id !== me).map((r) => ({ value: r.id, label: r.name, avatar: r.avatar }));
  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="Ask for approval"
      footer={
        <>
          <Button label="Cancel" variant="secondary" onPress={onClose} />
          <Button
            label="Send"
            loading={submit.isPending}
            disabled={!reviewer}
            onPress={async () => {
              if (!reviewer) return;
              setError(null);
              try {
                await submit.mutateAsync({ reviewerId: reviewer, note });
                onClose();
                setNote('');
                toast(`Sent to ${options.find((o) => o.value === reviewer)?.label ?? 'the approver'} for approval`);
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          />
        </>
      }
    >
      {error ? <Banner message={error} /> : null}
      <PickerField
        label="Who should approve it?"
        people
        value={reviewer}
        onChange={setReviewer}
        options={options}
        placeholder="Choose a person"
      />
      <Txt variant="caption" tone="subtle">
        {options.length
          ? 'Only people allowed to approve work in this chat are listed.'
          : 'Nobody can approve work here yet. Ask an administrator to give someone approval access.'}
      </Txt>
      <TextField label="Note (optional)" value={note} onChangeText={setNote} multiline maxLength={2000} />
    </Sheet>
  );
}

function Checklist({
  taskId,
  items,
  loading,
  editable,
}: {
  taskId: string;
  items?: { id: string; title: string; is_done: boolean; position: number }[];
  loading: boolean;
  editable: boolean;
}) {
  const { colors } = useTheme();
  const m = useChecklistMutations(taskId);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = items ?? [];
  const done = list.filter((i) => i.is_done).length;
  if (!editable && !list.length) return null;
  return (
    <View>
      <SectionTitle
        title="Checklist"
        action={
          list.length ? (
            <Txt variant="caption" tone="subtle" numeric>
              {done} of {list.length} done
            </Txt>
          ) : undefined
        }
      />
      {loading ? <LoadingState /> : null}
      {error ? <Banner message={error} /> : null}
      {list.map((i) => (
        <View key={i.id} style={[styles.checkRow, { borderBottomColor: colors.borderSubtle }]}>
          <Checkbox
            label={i.title}
            checked={i.is_done}
            disabled={!editable || m.toggle.isPending}
            onChange={(v) => m.toggle.mutateAsync({ id: i.id, is_done: v }).catch((e: unknown) => setError(errorMessage(e)))}
          />
          <Txt style={{ flex: 1 }} strike={i.is_done} tone={i.is_done ? 'subtle' : 'default'}>
            {i.title}
          </Txt>
          {editable ? (
            <IconButton
              icon={X}
              label={`Remove ${i.title}`}
              onPress={() => m.remove.mutateAsync(i.id).catch((e: unknown) => setError(errorMessage(e)))}
            />
          ) : null}
        </View>
      ))}
      {editable ? (
        <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center', marginTop: space.sm }}>
          <View style={{ flex: 1 }}>
            <TextField
              label="New checklist item"
              hideLabel
              placeholder="Add an item"
              value={text}
              onChangeText={setText}
              maxLength={200}
              onSubmitEditing={() => text.trim() && add()}
            />
          </View>
          <IconButton icon={Plus} label="Add checklist item" onPress={() => add()} disabled={!text.trim() || m.add.isPending} />
        </View>
      ) : null}
    </View>
  );
  function add() {
    setError(null);
    m.add
      .mutateAsync({ title: text, position: list.length })
      .then(() => setText(''))
      .catch((e: unknown) => setError(errorMessage(e)));
  }
}

function Comments({
  taskId,
  items,
  canComment,
}: {
  taskId: string;
  items?: { id: string; body: string; created_at: string; author: { display_name: string; avatar_path: string | null } | null }[];
  canComment: boolean;
}) {
  const add = useAddComment(taskId);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <View style={{ gap: space.sm }}>
      <SectionTitle title="Comments" />
      {(items ?? []).map((c) => (
        <View key={c.id} style={{ flexDirection: 'row', gap: space.sm }}>
          <Avatar name={c.author?.display_name ?? '?'} path={c.author?.avatar_path} size={28} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="label">
              {c.author?.display_name ?? 'Unknown'}{' '}
              <Txt variant="caption" tone="subtle">
                {formatRelative(c.created_at)}
              </Txt>
            </Txt>
            <Txt variant="bodySmall">{c.body}</Txt>
          </View>
        </View>
      ))}
      {items && !items.length ? (
        <Txt variant="bodySmall" tone="subtle">
          No comments yet.
        </Txt>
      ) : null}
      {error ? <Banner message={error} /> : null}
      {canComment ? (
        <>
          <TextField
            label="Add a comment"
            hideLabel
            placeholder="Write an update…"
            value={text}
            onChangeText={setText}
            multiline
            maxLength={4000}
          />
          <Button
            label="Post comment"
            variant="secondary"
            size="sm"
            style={{ alignSelf: 'flex-end' }}
            disabled={!text.trim()}
            loading={add.isPending}
            onPress={() => {
              setError(null);
              add
                .mutateAsync(text)
                .then(() => setText(''))
                .catch((e: unknown) => setError(errorMessage(e)));
            }}
          />
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  source: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.surface, padding: space.md, gap: 6 },
  history: { paddingVertical: space.sm, gap: 2, borderBottomWidth: StyleSheet.hairlineWidth },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs, borderBottomWidth: StyleSheet.hairlineWidth },
});

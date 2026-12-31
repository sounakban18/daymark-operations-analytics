import type { Permission } from '@/lib/permissions';

import { STATUS_LABEL, type TaskStatus } from './api';

// What the signed-in person may do with a task, and the single "next step" to
// offer. UI only: mirrors tasks_before_write and submit_task_for_review
// (supabase/migrations/20261027000002_security.sql). The database decides.

export type TaskFacts = {
  status: TaskStatus;
  createdBy: string;
  assigneeId: string | null;
  coAssignees?: string[];
  reviewerId: string | null;
  groupId: string | null;
};

/** `can` as provided by useAuth(): (permission, groupId, orgWideOnly). */
export type Can = (p: Permission, groupId?: string | null, orgWide?: boolean) => boolean;

export type NextStep =
  | { kind: 'start' } // To do → In progress
  | { kind: 'complete' }
  | { kind: 'ask_approval' }
  | { kind: 'approve' } // the reviewer decides (approve / send back)
  | { kind: 'reopen' }
  | { kind: 'none' };

const OPEN: TaskStatus[] = ['todo', 'in_progress', 'blocked'];

export const VIEW_ONLY_REASON = 'View only. Administrators can see every task, but only the people working on it can change it.';

/** viewOnly: an administrator looking at a task they have no other access to (can_view_task). */
export function taskAbilities(me: string, can: Can, t: TaskFacts, reviewerName?: string | null, viewOnly = false) {
  if (viewOnly) {
    return {
      isManager: false,
      canChangeStatus: false,
      canEditChecklist: false,
      canAskApproval: false,
      canDecide: false,
      needsApproval: t.reviewerId !== null,
      next: { kind: 'none' } as NextStep,
      reason: VIEW_ONLY_REASON as string | null,
      otherStatuses: [] as TaskStatus[],
      offerApproval: false,
    };
  }
  const scope = t.groupId;
  const personal = scope === null;
  const isCreator = t.createdBy === me;
  const isAssignee = t.assigneeId === me || !!t.coAssignees?.includes(me);
  // tasks_before_write: "manager" = creator with update_own, or anyone with assign.
  const isManager = (isCreator && can('tasks.update_own', scope, personal)) || can('tasks.assign', scope, personal);
  const canChangeStatus = isManager || (isAssignee && can('tasks.update_assigned', scope, personal));
  const canEditChecklist = isCreator || isAssignee || can('tasks.assign', scope, personal);
  // submit_task_for_review: only the assignee (or the creator when unassigned), only while open.
  const owner = (t.assigneeId ?? t.createdBy) === me || !!t.coAssignees?.includes(me);
  const open = OPEN.includes(t.status);
  const canAskApproval = owner && open;
  const canDecide = t.status === 'in_review' && t.reviewerId === me && can('approvals.decide', scope, personal);
  // A reviewer on an open task means it went back for changes: it can't be completed directly.
  const needsApproval = t.reviewerId !== null;

  let next: NextStep = { kind: 'none' };
  let reason: string | null = null;
  if (t.status === 'in_review') {
    if (canDecide) next = { kind: 'approve' };
    else reason = `Waiting for approval from ${reviewerName ?? 'the approver'}.`;
  } else if (t.status === 'completed') {
    if (canChangeStatus) next = { kind: 'reopen' };
  } else if (needsApproval) {
    if (canAskApproval) next = { kind: 'ask_approval' };
    else if (canChangeStatus && t.status === 'todo') next = { kind: 'start' };
    if (!canAskApproval) reason = 'This task needs approval before it can be marked done. Only the person doing it can ask for approval.';
  } else if (canChangeStatus) {
    next = t.status === 'todo' ? { kind: 'start' } : { kind: 'complete' };
  } else if (canAskApproval) {
    next = { kind: 'ask_approval' };
  }
  if (next.kind === 'none' && !reason && open && !canChangeStatus) {
    reason = 'Only the person doing this task, or whoever manages it, can change its status.';
  }

  // Every other transition stays available in "Change status".
  const otherStatuses: TaskStatus[] =
    !canChangeStatus || !open
      ? []
      : [...OPEN, ...(needsApproval ? [] : (['completed'] as TaskStatus[]))].filter(
          (s) => s !== t.status && !(next.kind === 'start' && s === 'in_progress') && !(next.kind === 'complete' && s === 'completed'),
        );

  return {
    isManager,
    canChangeStatus,
    canEditChecklist,
    canAskApproval,
    canDecide,
    needsApproval,
    next,
    reason,
    otherStatuses,
    /** "Ask for approval" as a secondary option when it isn't already the next step. */
    offerApproval: canAskApproval && next.kind !== 'ask_approval',
  };
}

export const NEXT_LABEL: Record<Exclude<NextStep['kind'], 'none' | 'approve'>, string> = {
  start: 'Start working',
  complete: 'Mark done',
  ask_approval: 'Ask for approval',
  reopen: 'Reopen',
};

export const moveLabel = (s: TaskStatus) => (s === 'completed' ? 'Mark done' : `Move to ${STATUS_LABEL[s]}`);

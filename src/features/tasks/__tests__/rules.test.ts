import type { Permission } from '@/lib/permissions';

import { taskAbilities, type Can, type TaskFacts } from '../rules';

const ME = 'me';
const OTHER = 'other';
const holds =
  (...perms: Permission[]): Can =>
  (p) =>
    perms.includes(p);
const task = (over: Partial<TaskFacts>): TaskFacts => ({
  status: 'todo',
  createdBy: OTHER,
  assigneeId: ME,
  reviewerId: null,
  groupId: 'g1',
  ...over,
});

describe('view-only: an administrator looking at a task they have no other access to', () => {
  it('offers nothing to do and says why, even though their role holds every permission', () => {
    const a = taskAbilities(ME, () => true, task({ assigneeId: ME, createdBy: ME }), null, true);
    expect(a.next.kind).toBe('none');
    expect(a.isManager).toBe(false);
    expect(a.canChangeStatus).toBe(false);
    expect(a.canEditChecklist).toBe(false);
    expect(a.canAskApproval).toBe(false);
    expect(a.offerApproval).toBe(false);
    expect(a.otherStatuses).toEqual([]);
    expect(a.reason).toMatch(/View only/);
  });
  it('is off by default', () => {
    expect(taskAbilities(ME, () => true, task({})).isManager).toBe(true);
  });
});

describe('taskAbilities mirrors tasks_before_write / submit_task_for_review', () => {
  it('assignee with update_assigned: Start, then Mark done; every other status in "Change status"', () => {
    const can = holds('tasks.update_assigned');
    const a = taskAbilities(ME, can, task({}));
    expect(a.next.kind).toBe('start');
    expect(a.otherStatuses).toEqual(['blocked', 'completed']);
    const b = taskAbilities(ME, can, task({ status: 'in_progress' }));
    expect(b.next.kind).toBe('complete');
    expect(b.otherStatuses).toEqual(['todo', 'blocked']);
    expect(b.offerApproval).toBe(true); // optional approval stays available
  });

  it('a task that went back for changes cannot be marked done directly (trigger rule)', () => {
    const a = taskAbilities(ME, holds('tasks.update_assigned'), task({ status: 'in_progress', reviewerId: OTHER }));
    expect(a.next.kind).toBe('ask_approval');
    expect(a.otherStatuses).not.toContain('completed');
  });

  it('explains why a manager cannot finish a task that needs approval', () => {
    const a = taskAbilities(ME, holds('tasks.assign'), task({ status: 'in_progress', assigneeId: OTHER, reviewerId: OTHER }));
    expect(a.next.kind).toBe('none');
    expect(a.reason).toMatch(/needs approval/);
    expect(a.otherStatuses).toEqual(['todo', 'blocked']);
  });

  it('only the assignee (or creator when unassigned) may ask for approval', () => {
    expect(taskAbilities(ME, holds(), task({ assigneeId: OTHER })).canAskApproval).toBe(false);
    expect(taskAbilities(ME, holds(), task({ assigneeId: null, createdBy: ME })).canAskApproval).toBe(true);
    expect(taskAbilities(ME, holds(), task({ status: 'completed' })).canAskApproval).toBe(false);
  });

  it('in review: the reviewer with approvals.decide decides; everyone else waits; no direct status change', () => {
    const t = task({ status: 'in_review', reviewerId: ME });
    expect(taskAbilities(ME, holds('approvals.decide'), t).next.kind).toBe('approve');
    const waiting = taskAbilities(ME, holds('tasks.assign'), task({ status: 'in_review', reviewerId: OTHER }), 'Arun');
    expect(waiting.next.kind).toBe('none');
    expect(waiting.reason).toBe('Waiting for approval from Arun.');
    expect(waiting.otherStatuses).toEqual([]);
  });

  it('done: only someone who can change status may reopen', () => {
    expect(taskAbilities(ME, holds('tasks.update_assigned'), task({ status: 'completed' })).next.kind).toBe('reopen');
    expect(taskAbilities(ME, holds(), task({ status: 'completed' })).next.kind).toBe('none');
  });

  it('without permission: no status actions, and a reason', () => {
    const a = taskAbilities(ME, holds(), task({ assigneeId: OTHER }));
    expect([a.canChangeStatus, a.next.kind, a.otherStatuses.length]).toEqual([false, 'none', 0]);
    expect(a.reason).toMatch(/Only the person doing this task/);
  });

  it('personal tasks need org-wide permissions (scoped grants do not count)', () => {
    const scopedOnly: Can = (p, _g, orgWide) => p === 'tasks.update_assigned' && !orgWide;
    expect(taskAbilities(ME, scopedOnly, task({ groupId: null })).canChangeStatus).toBe(false);
    expect(taskAbilities(ME, scopedOnly, task({ groupId: 'g1' })).canChangeStatus).toBe(true);
  });
});

import { waitingText } from '@/features/availability/availability';
import { canEditMessage, EDIT_WINDOW_MS, isFirstUnread } from '@/features/chat/messageRules';

import {
  localDate,
  nextFullHour,
  NO_REPEAT,
  repeatProblem,
  repeatSummary,
  ruleFromSeries,
  scheduleArgs,
  withFrequency,
  withStart,
  type RepeatRule,
} from '../recurrence';
import { myTasksFilter } from '../api';
import { taskAbilities } from '../rules';

// Dates are built in local time so these read the same in any time zone.
const monday9 = new Date(2026, 10, 2, 9, 0).toISOString(); // Mon, Nov 2 2026, 09:00 local
const rule = (r: Partial<RepeatRule>): RepeatRule => ({ ...NO_REPEAT, frequency: 'weekly', startAt: monday9, weekdays: [1], ...r });

describe('repeat summary', () => {
  it('reads as a plain sentence', () => {
    expect(repeatSummary(NO_REPEAT)).toBe('Does not repeat');
    expect(repeatSummary(rule({ frequency: 'daily' }))).toMatch(/^Repeats every day at 9:00/);
    expect(repeatSummary(rule({}))).toMatch(/^Repeats every Monday at 9:00/);
    expect(repeatSummary(rule({ weekdays: [4, 1] }))).toMatch(/^Repeats every Monday and Thursday at/);
    expect(repeatSummary(rule({ frequency: 'monthly', monthDay: 31 }))).toMatch(/^Repeats on the 31st of every month/);
    expect(repeatSummary(rule({ frequency: 'monthly', monthDay: 12 }))).toMatch(/on the 12th of/);
    expect(repeatSummary(rule({ endType: 'after', endCount: 1 }))).toMatch(/, 1 time$/);
    expect(repeatSummary(rule({ endType: 'after', endCount: 5 }))).toMatch(/, 5 times$/);
    expect(repeatSummary(rule({ endType: 'on_date', endDate: new Date(2026, 11, 31, 12).toISOString() }))).toMatch(/until .*2026$/);
  });
});

describe('choosing a schedule', () => {
  const now = new Date(2026, 9, 30, 10, 20);
  it('starts at the next full hour, from what that date says', () => {
    expect(new Date(nextFullHour(now)).getHours()).toBe(11);
    expect(new Date(nextFullHour(now)).getMinutes()).toBe(0);
    const r = withFrequency(NO_REPEAT, 'weekly', now);
    expect(r.weekdays).toEqual([now.getDay()]);
    expect(withFrequency(NO_REPEAT, 'monthly', now).monthDay).toBe(30);
  });
  it('moving the start keeps a simple pattern in step, but not a chosen set of days', () => {
    expect(withStart(rule({}), new Date(2026, 10, 5, 9).toISOString()).weekdays).toEqual([4]);
    expect(withStart(rule({ weekdays: [1, 3] }), new Date(2026, 10, 5, 9).toISOString()).weekdays).toEqual([1, 3]);
  });
});

describe('what must be fixed before saving (the database checks again)', () => {
  const now = new Date(2026, 9, 30).getTime();
  it('lets a good schedule through, and "does not repeat" needs nothing', () => {
    expect(repeatProblem(NO_REPEAT, null, now)).toBeNull();
    expect(repeatProblem(rule({}), null, now)).toBeNull();
  });
  it('explains each problem', () => {
    expect(repeatProblem(rule({ startAt: null }), null, now)).toMatch(/when it starts/);
    expect(repeatProblem(rule({ startAt: new Date(2026, 8, 1).toISOString() }), null, now)).toMatch(/from now on/);
    expect(repeatProblem(rule({}), new Date(2026, 10, 2, 8).toISOString(), now)).toMatch(/after the start/);
    expect(repeatProblem(rule({ weekdays: [] }), null, now)).toMatch(/one day of the week/);
    expect(repeatProblem(rule({ frequency: 'monthly', monthDay: 0 }), null, now)).toMatch(/1 to 31/);
    expect(repeatProblem(rule({ endType: 'on_date' }), null, now)).toMatch(/date it should end/);
    expect(repeatProblem(rule({ endType: 'on_date', endDate: new Date(2026, 9, 31).toISOString() }), null, now)).toMatch(
      /before it starts/,
    );
    expect(repeatProblem(rule({ endType: 'after', endCount: 0 }), null, now)).toMatch(/1 to 1000/);
  });
});

describe('what is sent to the server', () => {
  it('sends the due time as a length, like a meeting', () => {
    const args = scheduleArgs(rule({}), new Date(2026, 10, 2, 17).toISOString());
    expect(args.p_due_after_minutes).toBe(8 * 60);
    expect(scheduleArgs(rule({}), null).p_due_after_minutes).toBeNull();
    expect(args.p_time_zone).toBeTruthy();
  });
  it('sends only the fields of the chosen pattern', () => {
    expect(scheduleArgs(rule({ frequency: 'daily', weekdays: [1] }), null).p_weekdays).toEqual([]);
    expect(scheduleArgs(rule({ monthDay: 5 }), null).p_month_day).toBeNull();
    expect(scheduleArgs(rule({ endType: 'never', endCount: 9 }), null).p_end_count).toBeNull();
    const end = new Date(2026, 11, 31, 23).toISOString();
    expect(scheduleArgs(rule({ endType: 'on_date', endDate: end }), null).p_end_date).toBe(localDate(end));
  });
  it('a stored end date stays on its calendar day', () => {
    const r = ruleFromSeries({
      frequency: 'daily',
      weekdays: [],
      month_day: null,
      start_at: monday9,
      end_type: 'on_date',
      end_date: '2026-12-31',
      end_count: null,
    });
    expect(localDate(r.endDate as string)).toBe('2026-12-31');
  });
});

describe('co-assignees have the same rights as the lead (mirrors tasks_before_write)', () => {
  const can = (p: string) => p === 'tasks.update_assigned';
  const facts = { status: 'todo' as const, createdBy: 'boss', assigneeId: 'lead', coAssignees: ['co'], reviewerId: null, groupId: 'g' };
  it('can change status and ask for approval; strangers cannot', () => {
    expect(taskAbilities('co', can, facts).canAskApproval).toBe(true);
    expect(taskAbilities('co', can, facts).next.kind).toBe('start');
    expect(taskAbilities('stranger', can, facts).canAskApproval).toBe(false);
    expect(taskAbilities('stranger', can, facts).next.kind).toBe('none');
  });
});

describe('message editing window (mirrors edit_message)', () => {
  const sent = Date.parse('2026-10-30T10:00:00Z');
  const m = { author_id: 'me', created_at: new Date(sent).toISOString() };
  it('own message, for 15 minutes', () => {
    expect(canEditMessage(m, 'me', sent + EDIT_WINDOW_MS - 1)).toBe(true);
    expect(canEditMessage(m, 'me', sent + EDIT_WINDOW_MS)).toBe(false);
    expect(canEditMessage(m, 'someone else', sent)).toBe(false);
  });
  it('not while it is still sending', () => {
    expect(canEditMessage({ ...m, pending: 'sending' }, 'me', sent)).toBe(false);
  });
});

describe('offline mode wording', () => {
  it('says what is waiting, in plain words', () => {
    expect(waitingText({ notifications: 0, messages: 0 })).toBe('');
    expect(waitingText({ notifications: 1, messages: 0 })).toBe('1 notification');
    expect(waitingText({ notifications: 3, messages: 1 })).toBe('3 notifications and 1 message');
    expect(waitingText({ notifications: 0, messages: 2 })).toBe('2 messages');
  });
});

jest.mock('expo-router', () => ({ useRouter: jest.fn(), usePathname: jest.fn(), Link: () => null }));
jest.mock('@/lib/supabase', () => ({ db: jest.fn(), clientEndpoint: null }));

describe('My tasks filter', () => {
  it('includes what I am on, and private tasks I made with nobody on them', () => {
    expect(myTasksFilter('me')).toBe('assignee_id.eq.me,co_assignees.cs.{me},and(created_by.eq.me,assignee_id.is.null,group_id.is.null)');
  });
});

describe('New messages line', () => {
  const at = (m: number) => new Date(2026, 9, 31, 10, m).toISOString();
  const lastRead = at(10);
  it('marks the first message from someone else since I last read', () => {
    expect(isFirstUnread({ author_id: 'them', created_at: at(11) }, { created_at: at(9) }, lastRead, 'me')).toBe(true);
    expect(isFirstUnread({ author_id: 'them', created_at: at(12) }, { created_at: at(11) }, lastRead, 'me')).toBe(false);
  });
  it('ignores my own messages, old messages and chats I never opened', () => {
    expect(isFirstUnread({ author_id: 'me', created_at: at(11) }, { created_at: at(9) }, lastRead, 'me')).toBe(false);
    expect(isFirstUnread({ author_id: 'them', created_at: at(9) }, { created_at: at(8) }, lastRead, 'me')).toBe(false);
    expect(isFirstUnread({ author_id: 'them', created_at: at(11) }, { created_at: at(9) }, null, 'me')).toBe(false);
  });
});

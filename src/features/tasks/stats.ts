import { useQuery } from '@tanstack/react-query';

import { addDays, startOfDay, startOfWeek } from '@/lib/dates';
import { unwrap } from '@/lib/errors';
import { db } from '@/lib/supabase';

import type { TaskStatus } from './api';

export type StatTask = { status: string; due_at: string | null; completed_at: string | null };

export type WeekStats = {
  dueThisWeek: number;
  doneThisWeek: number;
  /** 0–100, or null when nothing is due this week (no fake 0%). */
  completionPct: number | null;
  overdue: number;
  /** Last 7 local days, oldest first. */
  completedByDay: { date: Date; count: number }[];
  open: Record<Exclude<TaskStatus, 'completed'>, number>;
};

/** Pure: derive the "Your week" summary from the caller's own tasks. */
export function computeWeekStats(tasks: StatTask[], now = new Date()): WeekStats {
  const weekStart = startOfWeek(now);
  const weekEnd = addDays(weekStart, 7);
  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const completedByDay = days.map((d) => ({ date: d, count: 0 }));
  const open = { todo: 0, in_progress: 0, blocked: 0, in_review: 0 };
  let dueThisWeek = 0;
  let doneThisWeek = 0;
  let overdue = 0;

  for (const t of tasks) {
    const due = t.due_at ? new Date(t.due_at) : null;
    const done = t.status === 'completed';
    if (due && due >= weekStart && due < weekEnd) {
      dueThisWeek++;
      if (done) doneThisWeek++;
    }
    if (!done && due && due < now) overdue++;
    if (!done && t.status in open) open[t.status as keyof typeof open]++;
    if (done && t.completed_at) {
      const c = new Date(t.completed_at);
      const idx = days.findIndex((d) => c >= d && c < addDays(d, 1));
      if (idx >= 0) completedByDay[idx].count++;
    }
  }
  return {
    dueThisWeek,
    doneThisWeek,
    completionPct: dueThisWeek ? Math.round((doneThisWeek / dueThisWeek) * 100) : null,
    overdue,
    completedByDay,
    open,
  };
}

/** Home's headline. A failed load must never read as good news. */
export function attentionSummary(attention: number, failed: boolean): { title: string; subtitle: string } {
  if (failed) return { title: "Couldn't check your tasks", subtitle: 'Your deadlines and approvals may be out of date.' };
  return {
    title: attention ? `${attention} ${attention === 1 ? 'thing needs' : 'things need'} you` : "You're all caught up",
    subtitle: 'Deadlines and approvals waiting for you.',
  };
}

/** Only tasks assigned to the caller, filtered again by RLS: never counts hidden work. */
export function useMyWeekStats(userId: string, enabled = true) {
  return useQuery({
    queryKey: ['tasks', 'week-stats', userId],
    enabled,
    queryFn: async () => {
      const rows = unwrap(
        await db()
          .from('tasks')
          .select('status, due_at, completed_at')
          .or(`assignee_id.eq.${userId},co_assignees.cs.{${userId}}`)
          .limit(1000),
      );
      return computeWeekStats(rows);
    },
  });
}

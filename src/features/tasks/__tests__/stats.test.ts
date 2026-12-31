import { attentionSummary, computeWeekStats } from '../stats';

// Thursday 2026-10-29 12:00 local; week starts Monday 2026-10-26.
const NOW = new Date(2026, 9, 29, 12, 0);
const at = (d: number, h = 10) => new Date(2026, 9, d, h).toISOString();

describe('computeWeekStats', () => {
  it('reports no completion % when nothing is due this week (no fake 0%)', () => {
    const s = computeWeekStats([{ status: 'todo', due_at: at(10), completed_at: null }], NOW);
    expect(s.completionPct).toBeNull();
    expect(s.dueThisWeek).toBe(0);
  });

  it('computes completion, overdue, per-day completions and open status mix', () => {
    const s = computeWeekStats(
      [
        { status: 'completed', due_at: at(27), completed_at: at(27, 15) },
        { status: 'completed', due_at: at(30), completed_at: at(29, 9) },
        { status: 'in_progress', due_at: at(28), completed_at: null }, // overdue, due this week
        { status: 'blocked', due_at: at(31), completed_at: null },
        { status: 'in_review', due_at: null, completed_at: null },
        { status: 'completed', due_at: null, completed_at: at(15) }, // outside the 7-day window
      ],
      NOW,
    );
    expect(s.dueThisWeek).toBe(4);
    expect(s.doneThisWeek).toBe(2);
    expect(s.completionPct).toBe(50);
    expect(s.overdue).toBe(1);
    expect(s.open).toEqual({ todo: 0, in_progress: 1, blocked: 1, in_review: 1 });
    expect(s.completedByDay).toHaveLength(7);
    expect(s.completedByDay.map((d) => d.count)).toEqual([0, 0, 0, 0, 1, 0, 1]); // Oct 23..29
  });
});

describe('attentionSummary', () => {
  it('counts what needs you', () => {
    expect(attentionSummary(1, false).title).toBe('1 thing needs you');
    expect(attentionSummary(3, false).title).toBe('3 things need you');
    expect(attentionSummary(0, false).title).toBe("You're all caught up");
  });
  it('never says all caught up when loading failed', () => {
    expect(attentionSummary(0, true).title).toBe("Couldn't check your tasks");
    expect(attentionSummary(0, true).subtitle).toMatch(/out of date/);
  });
});

// Repeating tasks, the Google-Meet way: a start date and time, how often, and
// when it ends. Plain rules and wording only; the database computes the dates
// (task_series_next) and re-checks everything.

export type Frequency = 'daily' | 'weekly' | 'monthly';
export type EndType = 'never' | 'on_date' | 'after';

export type RepeatRule = {
  frequency: Frequency | 'none';
  startAt: string | null; // first time it appears (ISO)
  weekdays: number[]; // 0 = Sunday … 6 = Saturday
  monthDay: number; // 1–31; shorter months use their last day
  endType: EndType;
  endDate: string | null; // ISO; only its local date counts
  endCount: number;
};

export const NO_REPEAT: RepeatRule = {
  frequency: 'none',
  startAt: null,
  weekdays: [],
  monthDay: 1,
  endType: 'never',
  endDate: null,
  endCount: 10,
};

/** The next full hour: a sensible first start. */
export function nextFullHour(now = new Date()): string {
  const d = new Date(now);
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return d.toISOString();
}

/** Choosing a frequency starts from what the start date already says. */
export function withFrequency(rule: RepeatRule, frequency: RepeatRule['frequency'], now = new Date()): RepeatRule {
  if (frequency === 'none') return { ...rule, frequency };
  const startAt = rule.startAt ?? nextFullHour(now);
  const d = new Date(startAt);
  return {
    ...rule,
    frequency,
    startAt,
    weekdays: rule.weekdays.length ? rule.weekdays : [d.getDay()],
    monthDay: rule.frequency === 'monthly' ? rule.monthDay : d.getDate(),
  };
}

/** Moving the start keeps a simple pattern in step (single weekday, day of month). */
export function withStart(rule: RepeatRule, startAt: string | null): RepeatRule {
  if (!startAt) return { ...rule, startAt };
  const d = new Date(startAt);
  return {
    ...rule,
    startAt,
    weekdays: rule.weekdays.length <= 1 ? [d.getDay()] : rule.weekdays,
    monthDay: d.getDate(),
  };
}

const list = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

function weekdayName(day: number) {
  // 2023-01-01 was a Sunday.
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2023, 0, 1 + day)));
}

function ordinal(n: number) {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  return `${n}${['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}

/** "Repeats every Monday and Thursday at 9:00 AM, until Dec 31, 2026". */
export function repeatSummary(rule: RepeatRule, timeZone?: string): string {
  if (rule.frequency === 'none') return 'Does not repeat';
  const when =
    rule.frequency === 'daily'
      ? 'every day'
      : rule.frequency === 'weekly'
        ? rule.weekdays.length === 7
          ? 'every day'
          : `every ${list([...rule.weekdays].sort((a, b) => a - b).map(weekdayName))}`
        : `on the ${ordinal(rule.monthDay)} of every month`;
  const time = rule.startAt
    ? ` at ${new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(rule.startAt))}`
    : '';
  const end =
    rule.endType === 'after'
      ? `, ${rule.endCount} ${rule.endCount === 1 ? 'time' : 'times'}`
      : rule.endType === 'on_date' && rule.endDate
        ? `, until ${new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone }).format(new Date(rule.endDate))}`
        : '';
  return `Repeats ${when}${time}${end}`;
}

/** null when the rule can be saved, otherwise what to fix. The server checks again. */
export function repeatProblem(rule: RepeatRule, dueAt: string | null, now = Date.now()): string | null {
  if (rule.frequency === 'none') return null;
  if (!rule.startAt) return 'Choose when it starts.';
  const start = Date.parse(rule.startAt);
  if (start < now - 10 * 60_000) return 'Choose a start time from now on.';
  if (dueAt && Date.parse(dueAt) < start) return 'The due time must be after the start time.';
  if (rule.frequency === 'weekly' && !rule.weekdays.length) return 'Choose at least one day of the week.';
  if (rule.frequency === 'monthly' && !(rule.monthDay >= 1 && rule.monthDay <= 31)) return 'Choose a day of the month from 1 to 31.';
  if (rule.endType === 'on_date') {
    if (!rule.endDate) return 'Choose the date it should end on.';
    if (localDate(rule.endDate) < localDate(rule.startAt)) return 'It can’t end before it starts.';
  }
  if (rule.endType === 'after' && !(Number.isInteger(rule.endCount) && rule.endCount >= 1 && rule.endCount <= 1000)) {
    return 'Choose how many times it should repeat (1 to 1000).';
  }
  return null;
}

/** YYYY-MM-DD in the device's time zone. */
export function localDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Arguments for create_task_series / update_task_series. Times are kept in the device's zone. */
export function scheduleArgs(rule: RepeatRule, dueAt: string | null) {
  return {
    p_frequency: rule.frequency,
    p_weekdays: rule.frequency === 'weekly' ? rule.weekdays : [],
    p_month_day: rule.frequency === 'monthly' ? rule.monthDay : null,
    p_start_at: rule.startAt as string,
    p_due_after_minutes: dueAt && rule.startAt ? Math.round((Date.parse(dueAt) - Date.parse(rule.startAt)) / 60_000) : null,
    p_time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    p_end_type: rule.endType,
    p_end_date: rule.endType === 'on_date' && rule.endDate ? localDate(rule.endDate) : null,
    p_end_count: rule.endType === 'after' ? rule.endCount : null,
  };
}

/** A stored series as a rule, for showing its summary and editing it. */
export function ruleFromSeries(s: {
  frequency: string;
  weekdays: number[];
  month_day: number | null;
  start_at: string;
  end_type: string;
  end_date: string | null;
  end_count: number | null;
}): RepeatRule {
  return {
    frequency: s.frequency as Frequency,
    startAt: s.start_at,
    weekdays: s.weekdays,
    monthDay: s.month_day ?? 1,
    endType: s.end_type as EndType,
    // Noon keeps a date-only value on the same calendar day in any zone.
    endDate: s.end_date ? `${s.end_date}T12:00:00` : null,
    endCount: s.end_count ?? 10,
  };
}

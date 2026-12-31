// All timestamps are stored in UTC (timestamptz) and shown in the device's
// local time zone via Intl. Day math uses local calendar days (DST-safe:
// we step with setDate, never by adding 24h of milliseconds).

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function startOfWeek(d: Date): Date {
  // Monday-start week, matching the references.
  const x = startOfDay(d);
  const dow = (x.getDay() + 6) % 7;
  return addDays(x, -dow);
}

export function isSameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

export type DueState = 'overdue' | 'due_soon' | 'upcoming' | 'none' | 'done';

/** due_soon = within the next 48h (the "48-hour deadlines" reference). */
export function dueState(dueAt: string | null, completed: boolean, now = new Date()): DueState {
  if (completed) return 'done';
  if (!dueAt) return 'none';
  const due = new Date(dueAt).getTime();
  if (due < now.getTime()) return 'overdue';
  if (due - now.getTime() <= 48 * 3600 * 1000) return 'due_soon';
  return 'upcoming';
}

const timeFmt = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const dayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const longDayFmt = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'long', day: 'numeric' });

export function formatTime(iso: string): string {
  return timeFmt.format(new Date(iso));
}

export function formatDay(d: Date, now = new Date()): string {
  if (isSameDay(d, now)) return 'Today';
  if (isSameDay(d, addDays(now, 1))) return 'Tomorrow';
  if (isSameDay(d, addDays(now, -1))) return 'Yesterday';
  return dayFmt.format(d);
}

export function formatLongDay(d: Date): string {
  return longDayFmt.format(d);
}

export function formatDue(iso: string, now = new Date()): string {
  const d = new Date(iso);
  return `${formatDay(d, now)}, ${formatTime(iso)}`;
}

/** Compact relative time for lists: "now", "5m", "3h", "Yesterday", "Mon, Oct 21". */
export function formatRelative(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const diff = (now.getTime() - d.getTime()) / 1000;
  if (diff < 60) return 'now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m`;
  if (isSameDay(d, now)) return formatTime(iso);
  return formatDay(d, now);
}

export type AgendaSection<T> = { key: string; title: string; tone: 'danger' | 'default'; items: T[] };

/** Groups items into Overdue / one section per day / Later (beyond horizon). */
export function bucketAgenda<T extends { due_at: string | null }>(
  items: T[],
  from: Date,
  days: number,
  now = new Date(),
  includeOverdue = true,
): AgendaSection<T>[] {
  const sections: AgendaSection<T>[] = [];
  const sorted = [...items].filter((i) => i.due_at).sort((a, b) => a.due_at!.localeCompare(b.due_at!));
  if (includeOverdue) {
    const overdue = sorted.filter((i) => new Date(i.due_at!) < now && new Date(i.due_at!) < from);
    if (overdue.length) sections.push({ key: 'overdue', title: 'Overdue', tone: 'danger', items: overdue });
  }
  for (let i = 0; i < days; i++) {
    const day = addDays(startOfDay(from), i);
    const next = addDays(day, 1);
    const inDay = sorted.filter((t) => {
      const d = new Date(t.due_at!);
      return d >= day && d < next;
    });
    if (inDay.length) {
      sections.push({
        key: day.toISOString(),
        title: formatDay(day, now) === dayFmt.format(day) ? dayFmt.format(day) : `${formatDay(day, now)} · ${dayFmt.format(day)}`,
        tone: 'default',
        items: inDay,
      });
    }
  }
  return sections;
}

/** <input type="datetime-local"> value ↔ ISO, in local time. */
export function toLocalInputValue(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fromLocalInputValue(v: string): string | null {
  if (!v) return null;
  const d = new Date(v); // parsed as local time
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Coarse day group for long lists such as notifications. */
export function recencyGroup(iso: string, now = new Date()): 'Today' | 'Yesterday' | 'Earlier' {
  const d = new Date(iso);
  if (isSameDay(d, now)) return 'Today';
  return isSameDay(d, addDays(now, -1)) ? 'Yesterday' : 'Earlier';
}

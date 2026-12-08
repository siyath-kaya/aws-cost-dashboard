export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export class ToolInputError extends Error {}

const DAY_MS = 86_400_000;

export const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
export const fmt = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => fmt(new Date(toDate(s).getTime() + n * DAY_MS));
export const daysBetween = (start: string, end: string) => Math.round((toDate(end).getTime() - toDate(start).getTime()) / DAY_MS);
export const isRealDate = (s: string) => DATE_RE.test(s) && fmt(toDate(s)) === s;

export interface Period {
  start: string; // inclusive
  end: string; // exclusive, like Cost Explorer
  days: number;
}

// No dates given -> the last full calendar month. `end` is exclusive.
export function resolvePeriod(start?: string, end?: string, now = new Date()): Period {
  if (!start && !end) {
    const y = now.getUTCFullYear();
    const m = now.getUTCMonth();
    start = fmt(new Date(Date.UTC(y, m - 1, 1)));
    end = fmt(new Date(Date.UTC(y, m, 1)));
  }
  if (!start || !end) throw new ToolInputError("Give both 'start' and 'end' (YYYY-MM-DD, end exclusive), or neither for the last full month.");
  if (!isRealDate(start) || !isRealDate(end)) throw new ToolInputError("Dates must be real calendar dates in YYYY-MM-DD format.");
  if (start >= end) throw new ToolInputError("'start' must be before 'end' (end is exclusive).");
  return { start, end, days: daysBetween(start, end) };
}

// The equal-length period immediately before.
export const previousPeriod = (p: Period): Period => ({ start: addDays(p.start, -p.days), end: p.start, days: p.days });

export const firstOfMonth = (s: string) => `${s.slice(0, 7)}-01`;
export const firstOfNextMonth = (s: string) => {
  const d = toDate(s);
  return fmt(new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1)));
};

/**
 * Date ranges for dashboards, as whole UTC days in the URL (`from`/`to` = YYYY-MM-DD,
 * both inclusive). Pure: callers pass `now`.
 *
 * Days are UTC until per-site time zones arrive with analytics (Phase 9); the UI labels
 * them as UTC.
 */

export const MAX_RANGE_DAYS = 366;
export const DEFAULT_RANGE_DAYS = 30;
const DAY_MS = 86_400_000;
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface DayRange {
  /** Inclusive start, 00:00:00.000 UTC. */
  from: Date;
  /** Inclusive end day, 00:00:00.000 UTC. Query with `< toExclusive`. */
  to: Date;
  /** Start of the day after `to`. */
  toExclusive: Date;
  days: number;
}

export function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function formatIsoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseIsoDay(value: string | undefined): Date | null {
  if (!value || !ISO_DAY.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  // Rejects impossible dates such as 2026-02-31 (which Date would roll over).
  return Number.isNaN(date.getTime()) || formatIsoDay(date) !== value ? null : date;
}

function build(from: Date, to: Date): DayRange {
  const toExclusive = new Date(to.getTime() + DAY_MS);
  return { from, to, toExclusive, days: Math.round((toExclusive.getTime() - from.getTime()) / DAY_MS) };
}

/**
 * Resolves `from`/`to` URL values. Invalid or missing values fall back to the last
 * `defaultDays` days ending today; the end is clamped to today, reversed bounds are
 * swapped, and the span is capped at MAX_RANGE_DAYS (keeping the end).
 */
export function resolveDayRange(
  input: { from?: string; to?: string },
  now: Date,
  defaultDays = DEFAULT_RANGE_DAYS,
): DayRange {
  const today = startOfUtcDay(now);
  let to = parseIsoDay(input.to) ?? today;
  let from = parseIsoDay(input.from) ?? new Date(to.getTime() - (defaultDays - 1) * DAY_MS);
  if (to > today) to = today;
  if (from > to) [from, to] = [to, from];
  const earliest = new Date(to.getTime() - (MAX_RANGE_DAYS - 1) * DAY_MS);
  if (from < earliest) from = earliest;
  return build(from, to);
}

/** Every day in the range, for zero-filling time series. */
export function eachDay(range: DayRange): string[] {
  const out: string[] = [];
  for (let t = range.from.getTime(); t < range.toExclusive.getTime(); t += DAY_MS) {
    out.push(formatIsoDay(new Date(t)));
  }
  return out;
}

/** The range of equal length immediately before `range` (for "vs previous period"). */
export function previousRange(range: DayRange): DayRange {
  const to = new Date(range.from.getTime() - DAY_MS);
  const from = new Date(range.from.getTime() - range.days * DAY_MS);
  return build(from, to);
}

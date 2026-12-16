/**
 * Display formatting. Pure; fixed locale and UTC so server and client render identical
 * text (no hydration mismatches). Per-user locale/time zone come with preferences later.
 */

const LOCALE = "en-US";

const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const dateFmt = new Intl.DateTimeFormat(LOCALE, { dateStyle: "medium", timeZone: "UTC" });
const shortDayFmt = new Intl.DateTimeFormat(LOCALE, { month: "short", day: "numeric", timeZone: "UTC" });
const numberFmt = new Intl.NumberFormat(LOCALE);
const compactFmt = new Intl.NumberFormat(LOCALE, { notation: "compact", maximumFractionDigits: 1 });
const relativeFmt = new Intl.RelativeTimeFormat(LOCALE, { numeric: "auto" });

function toDate(value: Date | string): Date {
  return value instanceof Date ? value : new Date(value);
}

/** "Dec 16, 2026, 1:45 PM UTC" */
export function formatDateTime(value: Date | string): string {
  return `${dateTimeFmt.format(toDate(value))} UTC`;
}

/** "Dec 16, 2026" */
export function formatDate(value: Date | string): string {
  return dateFmt.format(toDate(value));
}

/** "Dec 16" — chart axes. Accepts YYYY-MM-DD. */
export function formatShortDay(value: Date | string): string {
  return shortDayFmt.format(
    typeof value === "string" && value.length === 10 ? new Date(`${value}T00:00:00Z`) : toDate(value),
  );
}

export function formatNumber(value: number): string {
  return numberFmt.format(value);
}

export function formatCompact(value: number): string {
  return compactFmt.format(value);
}

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 86_400_000],
  ["month", 30 * 86_400_000],
  ["week", 7 * 86_400_000],
  ["day", 86_400_000],
  ["hour", 3_600_000],
  ["minute", 60_000],
];

/** "3 hours ago", "in 2 days", "just now". */
export function formatRelative(value: Date | string, now: number): string {
  const diff = toDate(value).getTime() - now;
  for (const [unit, ms] of UNITS) {
    if (Math.abs(diff) >= ms) return relativeFmt.format(Math.round(diff / ms), unit);
  }
  return "just now";
}

/**
 * Change versus a previous period, as a signed percentage. Null when there is no
 * baseline (previous = 0), because "+∞%" is not meaningful.
 */
export function percentChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

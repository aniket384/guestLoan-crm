/** All business dates are "YYYY-MM-DD" strings in the configured business timezone. */
export const DEFAULT_TZ = "Asia/Kolkata";

export function todayStr(tz: string = DEFAULT_TZ, now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

const DAY = 86_400_000;
function toUtc(d: string) {
  const [y, m, dd] = d.split("-").map(Number);
  return Date.UTC(y, m - 1, dd);
}

export function diffDays(later: string, earlier: string): number {
  return Math.round((toUtc(later) - toUtc(earlier)) / DAY);
}

export function addDays(d: string, n: number): string {
  return new Date(toUtc(d) + n * DAY).toISOString().slice(0, 10);
}

export function isDateStr(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(toUtc(s)).toISOString().slice(0, 10) === s;
}

export function lastNDays(n: number, tz: string = DEFAULT_TZ): string[] {
  const t = todayStr(tz);
  return Array.from({ length: n }, (_, i) => addDays(t, i - (n - 1)));
}

export function fmtDate(d: string | null | undefined): string {
  if (!d) return "—";
  const [y, m, dd] = d.split("-");
  return `${dd}/${m}/${y}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: DEFAULT_TZ });
}

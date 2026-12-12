// Day arithmetic on plain `YYYY-MM-DD` dates and instants, in UTC: no daylight-saving hour in it.

/** Milliseconds in a day. */
export const DAY_MS = 86_400_000;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** `YYYY-MM-DD` plus a number of days, in UTC. */
export function addDays(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!DATE.test(date) || Number.isNaN(t)) throw new Error(`not a date: ${date}`);
  return new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `from` to `to` (both `YYYY-MM-DD`, read as UTC midnight), rounded down; NaN when either is not a date. */
export const daysBetween = (from: string, to: string): number => Math.floor((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

const DAY_MS = 86_400_000;

/** `YYYY-MM-DD` plus a number of days, in UTC. */
export function addDays(date: string, days: number): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(t)) throw new Error(`not a date: ${date}`);
  return new Date(t + days * DAY_MS).toISOString().slice(0, 10);
}

/** True for a name `Intl` knows as an IANA zone ("Europe/Lisbon", "UTC"). */
export function isTimeZone(tz: unknown): tz is string {
  if (typeof tz !== 'string' || tz === '') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

const formatters = new Map<string, Intl.DateTimeFormat>();

/**
 * The calendar date (`YYYY-MM-DD`) of the instant `now` in the person's IANA time zone. A zone that is
 * unset or that this runtime does not know counts as UTC (the column is unset until the app has sent
 * one, and a bad value must not stop a person's block). `now` is injectable for tests.
 */
export function todayIn(tz: string | null | undefined, now: Date = new Date()): string {
  const zone = isTimeZone(tz) ? tz : 'UTC';
  let f = formatters.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formatters.set(zone, f);
  }
  const parts = f.formatToParts(now);
  const get = (type: string): string => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

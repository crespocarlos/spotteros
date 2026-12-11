import { addDays, todayIn } from '../dates.ts';
import type { Db } from '../types.ts';

/** One person who needs a new block. */
export interface DuePerson {
  /** `allowed_users.id`. */
  id: string;
  /** The live schedule's last day; null when it has none or there is no schedule. */
  toDate: string | null;
  /** The person's own calendar day the decision was made on. */
  today: string;
}

/** No end date first, then the earlier end date; the sort is stable, so equals keep their id order. */
function waitOrder(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

/**
 * The people who need a new block: not removed, bound to an id and onboarded, whose live schedule has no end date,
 * has expired, or ends tomorrow or earlier (or who have no schedule).
 *
 * Ordered by how long they have waited, so a run that stops early (the time budget) reaches the people it deferred
 * first next time: no schedule or no end date first, then the oldest end date, then by id.
 *
 * "Today" is the person's own calendar day: `now` (an instant, default the real clock) is read in
 * each person's IANA time zone (`preferences.timezone`; UTC while it is unset). A text `YYYY-MM-DD`
 * instead of `now` is one date for everyone (tests, and a fixed re-run). Dates compare as text like the
 * dates in the table.
 */
export async function dueUsers(db: Db, now: Date | string = new Date()): Promise<DuePerson[]> {
  const result = await db.query(
    `SELECT au.id, p.timezone, s.to_date FROM allowed_users au
     JOIN preferences p ON au.user_id = p.user_id
     LEFT JOIN schedules s ON au.user_id = s.user_id
     WHERE au.removed_at IS NULL
       AND au.user_id IS NOT NULL
       AND p.onboarding_complete = 1
     ORDER BY au.id`,
  );
  return (result.rows as { id: unknown; timezone: string | null; to_date: string | null }[])
    .map((r) => ({ id: String(r.id), toDate: r.to_date, today: typeof now === 'string' ? now : todayIn(r.timezone, now) }))
    .filter((p) => p.toDate === null || p.toDate <= addDays(p.today, 1))
    .sort((a, b) => waitOrder(a.toDate, b.toDate));
}

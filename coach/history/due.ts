import { addDays, todayIn } from '../dates.ts';
import type { Db } from '../types.ts';

/**
 * Ids (`allowed_users.id`) of the people who need a new block: not removed, bound to an id and onboarded, whose live
 * schedule has no end date, has expired, or ends tomorrow or earlier (or who have no schedule).
 *
 * "Today" is the person's own calendar day: `now` (an instant, default the real clock) is read in
 * each person's IANA time zone (`preferences.timezone`; UTC while it is unset). A text `YYYY-MM-DD`
 * instead of `now` is one date for everyone (tests, and a fixed re-run). Dates compare as text like the
 * dates in the table.
 */
export async function dueUsers(db: Db, now: Date | string = new Date()): Promise<string[]> {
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
    .filter((r) => r.to_date === null || r.to_date <= addDays(typeof now === 'string' ? now : todayIn(r.timezone, now), 1))
    .map((r) => String(r.id));
}

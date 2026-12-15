import { addDays } from '../../lib/util/days.ts';
import { todayIn } from '../dates.ts';
import type { Db } from '../types.ts';

/** One person who needs a new block. */
export interface DuePerson {
  /** `allowed_users.id`. */
  id: string;
  /** The live schedule's last day; null when it has none or there is no schedule. */
  toDate: string | null;
  /** The person's own calendar day the decision was made on. */
  today: string;
  /** When the person asked for a new block (`preferences.block_request_at`, UTC `YYYY-MM-DD HH:MI:SS`); null when they did not. */
  requestedAt: string | null;
}

/**
 * How long after a profile is saved the frequent new-people run (`newUsers`) keeps trying to build a first block.
 * Past it, only the daily run tries again, and alerts: a failure that repeats would cost model calls on every frequent run.
 */
export const NEW_PROFILE_WINDOW_HOURS = 3;
const MS_PER_HOUR = 3_600_000;

/** No end date first, then the earlier end date; the sort is stable, so equals keep their id order. */
function waitOrder(a: string | null, b: string | null): number {
  if (a === b) return 0;
  if (a === null) return -1;
  if (b === null) return 1;
  return a < b ? -1 : 1;
}

/** The day a person started waiting: the end of their block, or the day they asked for a new one when that is earlier. */
const waitingSince = (p: DuePerson): string | null => {
  const asked = p.requestedAt?.slice(0, 10) ?? null;
  if (p.toDate === null || asked === null) return p.toDate;
  // Text dates: the earlier of the two (not Math.min, which would make numbers of them).
  return [asked, p.toDate].sort()[0] ?? p.toDate;
};

/**
 * The people who need a new block: not removed, bound to an id and onboarded, whose live schedule has no end date,
 * has expired, or ends tomorrow or earlier (or who have no schedule), or who asked for a new block
 * (`preferences.block_request_at`, `request_new_block`) whatever their end date.
 *
 * Ordered by how long they have waited, so a run that stops early (the time budget) reaches the people it deferred
 * first next time: no schedule or no end date first, then the oldest day they started waiting (`waitingSince`: the
 * end date, or the day of the request when earlier), then by id.
 *
 * "Today" is the person's own calendar day: `now` (an instant, default the real clock) is read in
 * each person's IANA time zone (`preferences.timezone`; UTC while it is unset). A text `YYYY-MM-DD`
 * instead of `now` is one date for everyone (tests, and a fixed re-run). Dates compare as text like the
 * dates in the table.
 */
export async function dueUsers(db: Db, now: Date | string = new Date()): Promise<DuePerson[]> {
  const result = await db.query(
    `SELECT au.id, p.timezone, s.to_date, p.block_request_at FROM allowed_users au
     JOIN preferences p ON au.user_id = p.user_id
     LEFT JOIN schedules s ON au.user_id = s.user_id
     WHERE au.removed_at IS NULL
       AND au.user_id IS NOT NULL
       AND p.onboarding_complete = 1
     ORDER BY au.id`,
  );
  return (result.rows as { id: unknown; timezone: string | null; to_date: string | null; block_request_at: string | null }[])
    .map((r) => ({ id: String(r.id), toDate: r.to_date, today: typeof now === 'string' ? now : todayIn(r.timezone, now), requestedAt: r.block_request_at }))
    .filter((p) => p.requestedAt !== null || p.toDate === null || p.toDate <= addDays(p.today, 1))
    .sort((a, b) => waitOrder(waitingSince(a), waitingSince(b)));
}

/**
 * The people waiting for a block, for the frequent `--new-only` run: not removed, bound, onboarded, and either with
 * no schedule row and a profile saved (`preferences.updated_at`, UTC `YYYY-MM-DD HH:MI:SS` from `save_profile`)
 * within `NEW_PROFILE_WINDOW_HOURS` of `now`, or with a request for a new block (`preferences.block_request_at`, the
 * same format) made within that window. Oldest first, then by id. One query; an empty answer is the usual one.
 */
export async function newUsers(db: Db, now: Date = new Date()): Promise<DuePerson[]> {
  const since = new Date(now.getTime() - NEW_PROFILE_WINDOW_HOURS * MS_PER_HOUR).toISOString().slice(0, 19).replace('T', ' ');
  const result = await db.query(
    `SELECT au.id, p.timezone, s.to_date, p.block_request_at FROM allowed_users au
     JOIN preferences p ON au.user_id = p.user_id
     LEFT JOIN schedules s ON au.user_id = s.user_id
     WHERE au.removed_at IS NULL
       AND au.user_id IS NOT NULL
       AND p.onboarding_complete = 1
       AND ((s.user_id IS NULL AND p.updated_at >= $1) OR p.block_request_at >= $1)
     ORDER BY COALESCE(p.block_request_at, p.updated_at), au.id`,
    [since],
  );
  return (result.rows as { id: unknown; timezone: string | null; to_date: string | null; block_request_at: string | null }[]).map((r) => ({
    id: String(r.id),
    toDate: r.to_date,
    today: todayIn(r.timezone, now),
    requestedAt: r.block_request_at,
  }));
}

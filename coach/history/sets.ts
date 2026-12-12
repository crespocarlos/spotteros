import { DEFAULT_BLOCK_WEEKS } from '../config.ts';
import { storedBlockWeeks } from '../dates.ts';
import type { Db } from '../types.ts';

/** One logged set. Weight is 0 for a bodyweight or timed set; a timed set has seconds and no reps. */
export interface LoggedSet {
  weightKg: number;
  reps: number | null;
  seconds: number | null;
  rpe: number | null;
}

/** The sets of one exercise in one session. */
export interface ExerciseSession {
  sessionId: number;
  loggedAt: string;
  /** `blocks.id` the session was logged against (null for a session from before block ids). */
  blockId: number | null;
  /** `from_date` of that block (`YYYY-MM-DD`), null when the block row is unavailable. */
  blockFrom: string | null;
  /** `to_date` of that block, when known: it gives the block's own length (its last week is the deload). */
  blockTo?: string | null;
  sets: LoggedSet[];
}

/** Sessions per exercise key, newest first. */
export type SetHistory = Record<string, ExerciseSession[]>;

/** Sessions of an exercise the coach reads back: enough for eight weeks at two or three a week. */
const SETS_SESSIONS_PER_EXERCISE = 12;
/** Only sessions this recent say anything about a plateau. */
const STALL_WINDOW_DAYS = 56;
/** A plateau needs this many build-week sessions of the exercise inside the window. */
export const STALL_MIN_BUILD_SESSIONS = 4;
const DAY_MS = 86400000;

/**
 * The last sessions of every exercise the person has logged sets for, newest first (one query,
 * `session_sets` of this user only), each with the block it was logged in. An exercise key is the
 * bank id the block stored; with `bankIds`, any other key (a stale or hand-made one) is left out.
 */
export async function loadSetHistory(db: Db, userId: string, { sessions = SETS_SESSIONS_PER_EXERCISE, bankIds }: { sessions?: number; bankIds?: ReadonlySet<string> } = {}): Promise<SetHistory> {
  const rows = await db.query(
    `WITH per_session AS (
       SELECT ss.exercise_key, ss.session_id, s.logged_at, s.block_id, b.from_date, b.to_date,
              ROW_NUMBER() OVER (PARTITION BY ss.exercise_key ORDER BY s.logged_at DESC, ss.session_id DESC) AS rn
         FROM session_sets ss JOIN sessions s ON s.id = ss.session_id
         LEFT JOIN blocks b ON b.id = s.block_id AND b.user_id = ss.user_id
        WHERE ss.user_id = $1
        GROUP BY ss.exercise_key, ss.session_id, s.logged_at, s.block_id, b.from_date, b.to_date
     )
     SELECT ss.exercise_key, ss.session_id::int AS session_id, p.logged_at, p.block_id::int AS block_id, p.from_date, p.to_date, p.rn::int AS rn, ss.weight_kg::float8 AS weight_kg, ss.reps::int AS reps, ss.seconds::int AS seconds, ss.rpe::float8 AS rpe
       FROM per_session p JOIN session_sets ss ON ss.exercise_key = p.exercise_key AND ss.session_id = p.session_id
      WHERE p.rn <= $2 AND ss.user_id = $1
      ORDER BY ss.exercise_key, p.rn, ss.set_index`,
    [userId, sessions],
  );
  const out: SetHistory = {};
  for (const r of rows.rows as Record<string, unknown>[]) {
    const key = String(r.exercise_key);
    if (bankIds && !bankIds.has(key)) continue;
    let list = out[key];
    if (!list) {
      list = [];
      out[key] = list;
    }
    const id = Number(r.session_id);
    let session = list.find((s) => s.sessionId === id);
    if (!session) {
      session = {
        sessionId: id,
        loggedAt: String(r.logged_at),
        blockId: r.block_id === null ? null : Number(r.block_id),
        blockFrom: r.from_date === null ? null : String(r.from_date),
        blockTo: r.to_date === null ? null : String(r.to_date),
        sets: [],
      };
      list.push(session);
    }
    session.sets.push({
      weightKg: Number(r.weight_kg),
      reps: r.reps === null ? null : Number(r.reps),
      seconds: r.seconds === null ? null : Number(r.seconds),
      rpe: r.rpe === null ? null : Number(r.rpe),
    });
  }
  return out;
}

/** The best set of a session as one number: estimated max for a loaded set, reps for bodyweight, seconds for a hold. */
export function topScore(sets: readonly LoggedSet[]): number {
  let best = 0;
  for (const s of sets) {
    // A trend score (w·(1 + reps/30) at every rep count), not the app's record e1RM (frontend/src/stats/records.ts).
    const score = s.seconds !== null ? s.seconds : s.weightKg > 0 ? s.weightKg * (1 + (s.reps ?? 0) / 30) : (s.reps ?? 0);
    if (score > best) best = score;
  }
  return best;
}

/** The stored block the facts are about: its sessions are placed by its own dates and deload weeks, even if its `blocks` row is gone. */
export interface CurrentBlock {
  blockId: number | null;
  fromDate: string;
  deloadWeeks: readonly number[];
}

/**
 * Whether a session was logged in a build week of its block: true for a build week, false for a
 * deload week, null when it cannot be placed (no block row and not the stored block). A week is
 * seven days from the block's `from_date`; a session after the block's last day counts as build.
 * The deload weeks are the stored schedule's `deload_weeks` for the stored block and the last week
 * of the block for any other (its last 7 days; week 4 when the block's end is not known).
 */
export function isBuildSession(session: Pick<ExerciseSession, 'loggedAt' | 'blockId' | 'blockFrom' | 'blockTo'>, current?: CurrentBlock | null): boolean | null {
  const stored = current && session.blockId !== null && session.blockId === current.blockId ? current : null;
  const from = stored?.fromDate ?? session.blockFrom;
  if (!from) return null;
  const days = Math.floor((Date.parse(`${session.loggedAt.slice(0, 10)}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
  if (!Number.isFinite(days)) return null;
  const week = Math.floor(days / 7) + 1;
  const lastWeek = from && session.blockTo ? storedBlockWeeks(from, session.blockTo) : DEFAULT_BLOCK_WEEKS;
  return !(stored?.deloadWeeks ?? [lastWeek]).includes(week);
}

/**
 * Exercises whose progress has stalled. Only sessions from the last `STALL_WINDOW_DAYS` and from
 * build weeks count (a lighter deload week is not a stall); there must be at least
 * `STALL_MIN_BUILD_SESSIONS` of them, and the best set of each of the last two must be no better
 * than the best of every session before it (flat or lower, twice in a row). One repeat is not a
 * stall. Exercise keys are returned sorted.
 */
export function stalledExercises(history: SetHistory, { now = new Date(), current = null }: { now?: Date; current?: CurrentBlock | null } = {}): string[] {
  const since = now.getTime() - STALL_WINDOW_DAYS * DAY_MS;
  return Object.entries(history)
    .filter(([, sessions]) => {
      const scores = sessions
        .filter((s) => Date.parse(s.loggedAt) >= since && isBuildSession(s, current) === true)
        .sort((a, b) => Date.parse(a.loggedAt) - Date.parse(b.loggedAt) || a.sessionId - b.sessionId)
        .map((s) => topScore(s.sets));
      if (scores.length < STALL_MIN_BUILD_SESSIONS) return false;
      const flat = (i: number) => (scores[i] ?? 0) <= Math.max(...scores.slice(0, i));
      return flat(scores.length - 1) && flat(scores.length - 2);
    })
    .map(([key]) => key)
    .sort();
}

const kg = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace(/\.0$/, ''));

/**
 * One short line for an exercise's latest session: "3 sets, top 60 kg x 8 (RPE 8)", "3 sets, top 12 reps",
 * "2 sets, top 40 s". The "top" set is the one with the best score. Null when there is nothing logged.
 */
export function lastTimeLine(session: ExerciseSession | undefined): string | null {
  if (!session || session.sets.length === 0) return null;
  const top = session.sets.reduce((a, b) => (topScore([b]) > topScore([a]) ? b : a));
  const what = top.seconds !== null ? `${top.seconds} s` : top.weightKg > 0 ? `${kg(top.weightKg)} kg x ${top.reps ?? 0}` : `${top.reps ?? 0} reps`;
  const rpe = top.rpe !== null ? ` (RPE ${kg(top.rpe)})` : '';
  return `${session.sets.length} set${session.sets.length === 1 ? '' : 's'}, top ${what}${rpe}`;
}

/** The last-time line for each exercise id in `ids` that has one; the prompt shows only the candidates of this block. */
export function lastTimeFor(history: SetHistory, ids: Iterable<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of [...new Set(ids)].sort()) {
    const line = lastTimeLine(history[id]?.[0]);
    if (line) out[id] = line;
  }
  return out;
}

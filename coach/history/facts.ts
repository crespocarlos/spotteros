import type { SessionsRow } from '../../lib/db/types.ts';
import { isBonusTitle } from '../../lib/schedule/bonus.ts';
import { loadBank } from '../bank.ts';
import { MAX_COUNTED_SECONDS, RECENT_EFFORTS, RETURNING_GAP_DAYS, SKIP_MIN_WORKOUTS } from '../config.ts';
import { addDays, storedBlockWeeks } from '../dates.ts';
import type { Db, Facts } from '../types.ts';
import type { SwapRecord } from './choices.ts';
import { loadSwaps, plannedAt } from './choices.ts';
import type { CurrentBlock, SetHistory } from './sets.ts';
import { loadSetHistory, STALL_MIN_BUILD_SESSIONS, stalledExercises } from './sets.ts';

const WINDOW_DAYS = 28;
/** A workout of 0 seconds is a timer that never ran; one above `MAX_COUNTED_SECONDS` was left running (the app excludes both). */
const DAY_MS = 86400000;

/** What `adapt` reads, plus plain-language lines for the prompt. */
export interface LoadedFacts extends Facts {
  lines: string[];
  /** The last sessions of each exercise with logged sets (empty when none): the source of the stalled list and the prompt's last-time lines. */
  setHistory: SetHistory;
}

const round = (n: number, places = 1) => Math.round(n * 10 ** places) / 10 ** places;

/** The parts of the stored schedule the facts need; null when it is missing or not a block of days. */
interface StoredBlock {
  fromDate: string;
  toDate: string;
  blockId: number | null;
  /** Weeks the block spans, from its own dates (the length it was saved with, not today's setting). */
  weeks: number;
  /** The 1-based weeks the block marks as lighter (its last week when the schedule does not say). */
  deloadWeeks: number[];
  /** Training days per week the block holds, without the optional bonus day (at least 1). */
  coreDays: number;
  /** Planned exercise ids per day title, as the coach saved them. */
  planned: Map<string, string[]>;
  /** The saved slots per day title, with their `day_index` and `slot_index` (null for a block saved before slots carried them). */
  slots: Map<string, StoredSlot[]>;
}

interface StoredSlot {
  id: string;
  dayIndex: number | null;
  slotIndex: number | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function readBlock(content: unknown): StoredBlock | null {
  let parsed: unknown;
  try {
    parsed = typeof content === 'string' ? JSON.parse(content) : content;
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.days)) return null;
  const { from_date: fromDate, to_date: toDate } = parsed;
  if (typeof fromDate !== 'string' || typeof toDate !== 'string') return null;
  const planned = new Map<string, string[]>();
  const slots = new Map<string, StoredSlot[]>();
  const index = (v: unknown): number | null => (Number.isInteger(v) ? (v as number) : null);
  let core = 0;
  for (const day of parsed.days) {
    if (!isRecord(day) || typeof day.title !== 'string') continue;
    // The bonus day in any language (lib/schedule/bonus.ts), as `isBonusDay` reads it in the app.
    if (!isBonusTitle(day.title)) core += 1;
    const daySlots = (Array.isArray(day.exercises) ? day.exercises : []).flatMap((e): StoredSlot[] =>
      isRecord(e) && typeof e.id === 'string' && e.id !== '' ? [{ id: e.id, dayIndex: index(e.day_index), slotIndex: index(e.slot_index) }] : [],
    );
    planned.set(
      day.title,
      daySlots.map((s) => s.id),
    );
    slots.set(day.title, daySlots);
  }
  const deloadWeeks = Array.isArray(parsed.deload_weeks) ? parsed.deload_weeks.filter((w): w is number => Number.isInteger(w)) : [];
  const weeks = storedBlockWeeks(fromDate, toDate);
  return {
    fromDate,
    toDate,
    blockId: typeof parsed.block_id === 'number' ? parsed.block_id : null,
    weeks,
    deloadWeeks: deloadWeeks.length > 0 ? deloadWeeks : [weeks],
    coreDays: Math.max(1, core),
    planned,
    slots,
  };
}

/**
 * The exercise ids a day planned when a session was logged (`at`): each saved slot, or the replacement of
 * the swap that was open on that slot then. A slot without indexes (a block saved before them) or a block
 * without an id keeps the saved exercise.
 */
function plannedForSession(block: StoredBlock, day: string, at: string, swaps: readonly SwapRecord[]): string[] {
  const { blockId } = block;
  return (block.slots.get(day) ?? []).map((s) =>
    blockId === null || s.dayIndex === null || s.slotIndex === null ? s.id : plannedAt(swaps, { blockId, dayIndex: s.dayIndex, slotIndex: s.slotIndex, exerciseId: s.id }, at),
  );
}

/**
 * Facts about how the athlete has been training, computed from the `sessions` table for this user
 * only. With the stored block (the one that is ending) they describe that block: workouts done
 * against the block's training days, clamped to the profile's days range, for the weeks that have
 * run; skip rates from `exercises_done` (a session without it says nothing about skipping and is
 * ignored, never counted as skipped); lengths that are 0 or above 6 hours left out, as in the app.
 * Without a stored block they fall back to the last 28 days against `daysMin` a week. A user
 * with no sessions gets null facts.
 */
export async function loadFacts(
  db: Db,
  userId: string,
  {
    daysMin,
    daysMax = daysMin,
    sessionMinutes,
    now = new Date(),
    bankIds = new Set(loadBank().map((e) => e.id)),
  }: { daysMin: number; daysMax?: number; sessionMinutes: number; now?: Date; bankIds?: ReadonlySet<string> },
): Promise<LoadedFacts> {
  const base: LoadedFacts = {
    adherence: null,
    avgSessionMinutes: null,
    sessionMinutesLimit: sessionMinutes,
    recentEfforts: [],
    avgEffort: null,
    skipRates: {},
    stalledExerciseIds: [],
    daysSinceLastSession: null,
    lines: [],
    setHistory: {},
  };
  const total = await db.query('SELECT COUNT(*) AS n FROM sessions WHERE user_id = $1', [userId]);
  if (Number(total.rows[0]?.n ?? 0) === 0) return { ...base, lines: ['No training history yet.'] };

  const last = await db.query('SELECT MAX(logged_at) AS last FROM sessions WHERE user_id = $1 AND logged_at <= $2', [userId, now.toISOString()]);
  const lastAt = typeof last.rows[0]?.last === 'string' ? Date.parse(last.rows[0].last) : Number.NaN;
  const daysSinceLastSession = Number.isFinite(lastAt) ? Math.max(0, Math.floor((now.getTime() - lastAt) / DAY_MS)) : null;

  const stored = await db.query('SELECT content FROM schedules WHERE user_id = $1', [userId]);
  const block = readBlock(stored.rows[0]?.content);
  const nowIso = now.toISOString();
  const nowDay = nowIso.slice(0, 10);

  // The window the facts describe: the stored block while it has begun, else the last 28 days.
  const inBlock = block !== null && block.fromDate <= nowDay;
  const since = inBlock ? block.fromDate : new Date(now.getTime() - WINDOW_DAYS * DAY_MS).toISOString();
  const until = inBlock ? addDays(block.toDate, 1) : nowIso;
  const columns = 'id, day, duration_seconds, exercises_done, logged_at';
  const rows = inBlock
    ? await db.query(`SELECT ${columns} FROM sessions WHERE user_id = $1 AND logged_at >= $2 AND logged_at < $3 AND logged_at <= $4 AND (block_id IS NULL OR block_id = $5)`, [
        userId,
        since,
        until,
        nowIso,
        block.blockId,
      ])
    : await db.query(`SELECT ${columns} FROM sessions WHERE user_id = $1 AND logged_at >= $2 AND logged_at <= $3`, [userId, since, nowIso]);
  const sessions = rows.rows as Pick<SessionsRow, 'id' | 'day' | 'duration_seconds' | 'exercises_done' | 'logged_at'>[];

  const efforts = await db.query('SELECT effort FROM sessions WHERE user_id = $1 AND effort IS NOT NULL AND logged_at <= $2 ORDER BY logged_at DESC, id DESC LIMIT $3', [
    userId,
    nowIso,
    RECENT_EFFORTS,
  ]);
  const recentEfforts = (efforts.rows as Pick<SessionsRow, 'effort'>[]).map((r) => Number(r.effort)).reverse();

  let planned: number;
  let windowLabel: string;
  if (inBlock) {
    const perWeek = Math.min(Math.max(block.coreDays, daysMin), Math.max(daysMax, daysMin));
    const elapsedDays = Math.max(1, Math.floor((Date.parse(`${nowDay}T00:00:00Z`) - Date.parse(`${block.fromDate}T00:00:00Z`)) / DAY_MS) + 1);
    // Only whole weeks count while the block runs; a block on its last day or past it counts all of them.
    const weeks = elapsedDays >= block.weeks * 7 - 1 ? block.weeks : Math.min(block.weeks, Math.max(1, Math.floor(elapsedDays / 7)));
    planned = perWeek * weeks;
    windowLabel = `this block (${weeks} week${weeks === 1 ? '' : 's'})`;
  } else {
    planned = Math.max(1, daysMin * (WINDOW_DAYS / 7));
    windowLabel = `the last ${WINDOW_DAYS} days`;
  }
  const completed = sessions.length;
  const durations = sessions.map((r) => Number(r.duration_seconds)).filter((s) => s > 0 && s <= MAX_COUNTED_SECONDS);

  const skipRates: Record<string, number> = {};
  if (inBlock) {
    // Each session is compared with what its day planned when it was logged: a slot swapped in the app
    // planned the replacement while the swap was open, so neither exercise reads as skipped for it.
    const swaps = block.blockId === null ? [] : await loadSwaps(db, userId, [block.blockId]);
    const opportunities = new Map<string, number>();
    const skipped = new Map<string, number>();
    for (const row of sessions) {
      const done = parseDone(row.exercises_done);
      if (done === null) continue;
      const order = plannedForSession(block, String(row.day), String(row.logged_at), swaps);
      // A session whose list holds none of the day's planned ids used other keys (offline fallback): no signal.
      if (done.size > 0 && !order.some((id) => done.has(id))) continue;
      // A skip is an exercise left out while a LATER one was done; whatever follows the last done exercise was
      // the workout ending early, which says nothing about that exercise.
      const lastDone = order.reduce((last, id, i) => (done.has(id) ? i : last), -1);
      order.forEach((id, i) => {
        if (i > lastDone) return;
        opportunities.set(id, (opportunities.get(id) ?? 0) + 1);
        if (!done.has(id)) skipped.set(id, (skipped.get(id) ?? 0) + 1);
      });
    }
    for (const [id, n] of opportunities) if (n >= SKIP_MIN_WORKOUTS && bankIds.has(id)) skipRates[id] = (skipped.get(id) ?? 0) / n;
  }

  const facts: LoadedFacts = {
    ...base,
    adherence: completed / planned,
    avgSessionMinutes: durations.length > 0 ? durations.reduce((a, b) => a + b, 0) / durations.length / 60 : null,
    recentEfforts,
    avgEffort: recentEfforts.length > 0 ? recentEfforts.reduce((a, b) => a + b, 0) / recentEfforts.length : null,
    skipRates,
    daysSinceLastSession,
  };
  facts.lines.push(`Completed ${completed} of ${planned} planned sessions in ${windowLabel}.`);
  if (daysSinceLastSession !== null && daysSinceLastSession >= RETURNING_GAP_DAYS) facts.lines.push(`The last logged workout was ${daysSinceLastSession} days ago.`);
  if (facts.avgSessionMinutes !== null) {
    facts.lines.push(`Sessions averaged ${Math.round(facts.avgSessionMinutes)} minutes, against a limit of ${sessionMinutes}.`);
  }
  if (facts.avgEffort !== null) {
    facts.lines.push(`The last ${recentEfforts.length} effort ratings (1 easy, 5 maximal), oldest first: ${recentEfforts.join(', ')} (average ${round(facts.avgEffort)}).`);
  }
  facts.setHistory = await loadSetHistory(db, userId, { bankIds });
  const current: CurrentBlock | null = block ? { blockId: block.blockId, fromDate: block.fromDate, deloadWeeks: block.deloadWeeks } : null;
  facts.stalledExerciseIds = stalledExercises(facts.setHistory, { now, current });
  if (facts.stalledExerciseIds.length > 0) {
    facts.lines.push(
      `Best set has not improved over the last ${STALL_MIN_BUILD_SESSIONS} or more build-week sessions (deload weeks left out) of: ${facts.stalledExerciseIds.join(', ')}. A main lift that stays in the plan should add load; others may be swapped.`,
    );
  }
  const skippedOften = Object.entries(skipRates).filter(([, rate]) => rate > 0);
  if (skippedOften.length > 0) {
    facts.lines.push(`Exercises left out of logged workouts: ${skippedOften.map(([id, rate]) => `${id} (${Math.round(rate * 100)}%)`).join(', ')}.`);
  }
  return facts;
}

/** The exercise keys a session completed; null when the session did not record them. */
function parseDone(value: unknown): Set<string> | null {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return null;
    }
  }
  return Array.isArray(parsed) ? new Set(parsed.filter((k): k is string => typeof k === 'string')) : null;
}

import type { ExerciseExclusionsRow, ExerciseFeedbackRow, ScheduleSwapsRow } from '../../lib/db/types.ts';
import { loadBank } from '../bank.ts';
import type { BankEntry, Db } from '../types.ts';

/** An exercise the person asked never to see again (`exercise_exclusions`, migration 013). */
export interface Exclusion {
  exerciseId: string;
  /** The name stored when it was excluded. */
  name: string;
  /** `asked` (Never again) or `hurts` (a rating with the reason "hurts"). */
  reason: 'asked' | 'hurts';
  createdAt: string;
}

/** The person's exclusions, oldest first. The coach removes every one from each candidate pool. */
export async function loadExclusions(db: Db, userId: string): Promise<Exclusion[]> {
  const rows = await db.query('SELECT exercise_id, exercise_name, reason, created_at FROM exercise_exclusions WHERE user_id = $1 ORDER BY created_at, id', [userId]);
  return (rows.rows as Pick<ExerciseExclusionsRow, 'exercise_id' | 'exercise_name' | 'reason' | 'created_at'>[]).map((r) => ({
    exerciseId: String(r.exercise_id),
    name: String(r.exercise_name),
    reason: r.reason === 'hurts' ? 'hurts' : 'asked',
    createdAt: String(r.created_at),
  }));
}

/** A rating the person left on an exercise (`exercise_feedback`) that the next block's prompt shows. */
export interface FeedbackNote {
  exerciseId: string;
  /** The name stored with the rating. */
  name: string;
  /** -1 (thumbs down), 0 (OK) or 1 (thumbs up). */
  rating: number;
  /** Reason codes (`hurts`, `no_equipment`, `too_hard`, `too_easy`, `dont_like`, `unclear`). */
  reasons: string[];
  /** The typed note, or null. Untrusted text. */
  note: string | null;
  createdAt: string;
}

const parseReasons = (text: unknown): string[] => {
  try {
    const value: unknown = JSON.parse(String(text));
    return Array.isArray(value) ? value.filter((r): r is string => typeof r === 'string') : [];
  } catch {
    // The column has a jsonb check, so this is unreachable short of a hand edit: no reasons.
    return [];
  }
};

/**
 * The ratings with a note or the reason `hurts` written after the previous block was saved (the newest
 * `blocks.created_at` of the person; every one when there is no block): the newest such row of each
 * exercise (every chip tap appends a row, so one exercise must not fill the prompt's cap), newest
 * first. The two columns differ in format (`blocks` has no zone and means UTC), so both are compared
 * as timestamps.
 */
export async function loadFeedback(db: Db, userId: string): Promise<FeedbackNote[]> {
  const rows = await db.query(
    `SELECT q.exercise_id, q.exercise_name, q.rating, q.reasons, q.note, q.created_at
       FROM (SELECT DISTINCT ON (f.exercise_id) f.id, f.exercise_id, f.exercise_name, f.rating, f.reasons, f.note, f.created_at
               FROM exercise_feedback f
              WHERE f.user_id = $1
                AND (f.note IS NOT NULL OR f.reasons::jsonb ? 'hurts')
                AND f.created_at::timestamptz > COALESCE(
                      (SELECT (b.created_at || '+00')::timestamptz FROM blocks b WHERE b.user_id = $1 ORDER BY b.number DESC, b.id DESC LIMIT 1),
                      '-infinity'::timestamptz)
              ORDER BY f.exercise_id, f.created_at DESC, f.id DESC) q
      ORDER BY q.created_at DESC, q.id DESC`,
    [userId],
  );
  return (rows.rows as Pick<ExerciseFeedbackRow, 'exercise_id' | 'exercise_name' | 'rating' | 'reasons' | 'note' | 'created_at'>[]).map((r) => ({
    exerciseId: String(r.exercise_id),
    name: String(r.exercise_name),
    rating: Number(r.rating),
    reasons: parseReasons(r.reasons),
    note: r.note === null || r.note === undefined ? null : String(r.note),
    createdAt: String(r.created_at),
  }));
}

/** One rating: 1 liked (Good), 0 neutral (OK), -1 disliked (Not for me). */
export type Rating = -1 | 0 | 1;

/** A person's newest rating of each exercise (`Rating`). */
export type Preferences = ReadonlyMap<string, Rating>;

/**
 * The newest rating of each exercise the bank knows, from any block (ties on `created_at` go to the higher
 * `id`); an empty map for a person with none. Unlike `loadFeedback` there is no block window and no filter on
 * notes: this map steers the choice (`rankKey`), the notes are only context for the model. A Not for me whose
 * only reason is `too_easy` counts as neutral (0): it asks for progression, not for another exercise, so it
 * neither releases an anchored main lift nor moves the exercise down.
 */
export async function loadPreferences(db: Db, userId: string, bank: readonly Pick<BankEntry, 'id'>[] = loadBank()): Promise<Preferences> {
  const rows = await db.query('SELECT DISTINCT ON (exercise_id) exercise_id, rating, reasons FROM exercise_feedback WHERE user_id = $1 ORDER BY exercise_id, created_at DESC, id DESC', [userId]);
  const known = new Set(bank.map((e) => e.id));
  const out = new Map<string, Rating>();
  for (const r of rows.rows as Pick<ExerciseFeedbackRow, 'exercise_id' | 'rating' | 'reasons'>[]) {
    const id = String(r.exercise_id);
    const rating = Number(r.rating);
    if (!known.has(id) || (rating !== 1 && rating !== 0 && rating !== -1)) continue;
    const reasons = parseReasons(r.reasons);
    out.set(id, rating === -1 && reasons.length === 1 && reasons[0] === 'too_easy' ? 0 : rating);
  }
  return out;
}

/**
 * One swap of the timeline (`schedule_swaps`): from `createdAt` until `endedAt` (open while null) the
 * slot `dayIndex`/`slotIndex` of block `blockId` planned `toExerciseId` instead of the saved exercise.
 * A swap is ended, never deleted, and at most one is open per slot.
 */
export interface SwapRecord {
  blockId: number;
  dayIndex: number;
  slotIndex: number;
  fromExerciseId: string;
  toExerciseId: string;
  createdAt: string;
  endedAt: string | null;
}

/** The person's swaps in the given blocks, oldest first. */
export async function loadSwaps(db: Db, userId: string, blockIds: readonly number[]): Promise<SwapRecord[]> {
  if (blockIds.length === 0) return [];
  const rows = await db.query(
    'SELECT block_id, day_index, slot_index, from_exercise_id, to_exercise_id, created_at, ended_at FROM schedule_swaps WHERE user_id = $1 AND block_id = ANY($2::bigint[]) ORDER BY created_at, id',
    [userId, [...blockIds]],
  );
  return (rows.rows as Pick<ScheduleSwapsRow, 'block_id' | 'day_index' | 'slot_index' | 'from_exercise_id' | 'to_exercise_id' | 'created_at' | 'ended_at'>[]).map((r) => ({
    blockId: Number(r.block_id),
    dayIndex: Number(r.day_index),
    slotIndex: Number(r.slot_index),
    fromExerciseId: String(r.from_exercise_id),
    toExerciseId: String(r.to_exercise_id),
    createdAt: String(r.created_at),
    endedAt: r.ended_at === null || r.ended_at === undefined ? null : String(r.ended_at),
  }));
}

const time = (iso: string): number => Date.parse(iso);

/** Where a slot is: its block and indexes, and the exercise the coach saved there. */
export interface SlotRef {
  blockId: number;
  dayIndex: number;
  slotIndex: number;
  exerciseId: string;
}

const ofSlot = (swaps: readonly SwapRecord[], s: SlotRef): SwapRecord[] => swaps.filter((w) => w.blockId === s.blockId && w.dayIndex === s.dayIndex && w.slotIndex === s.slotIndex);

/**
 * The exercise the slot planned at `at` (a session's `logged_at`): the replacement of the swap that was
 * open then (created at or before `at`, ended after it), else the saved exercise. An unreadable `at`
 * gives the saved exercise.
 */
export function plannedAt(swaps: readonly SwapRecord[], slot: SlotRef, at: string): string {
  const t = time(at);
  if (!Number.isFinite(t)) return slot.exerciseId;
  const open = ofSlot(swaps, slot).filter((w) => time(w.createdAt) <= t && (w.endedAt === null || t < time(w.endedAt)));
  return open[open.length - 1]?.toExerciseId ?? slot.exerciseId;
}

/** The exercise the slot planned at the block's end: the replacement of its open swap, else the saved exercise. */
export function plannedAtEnd(swaps: readonly SwapRecord[], slot: SlotRef): string {
  const open = ofSlot(swaps, slot).filter((w) => w.endedAt === null);
  return open[open.length - 1]?.toExerciseId ?? slot.exerciseId;
}

/** Every exercise the slot planned at some time in the block: the saved one and each replacement, in that order. */
export function plannedEver(swaps: readonly SwapRecord[], slot: SlotRef): string[] {
  return [...new Set([slot.exerciseId, ...ofSlot(swaps, slot).map((w) => w.toExerciseId)])];
}

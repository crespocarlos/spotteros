import type { BlockExercisesRow, BlocksRow } from '../../lib/db/types.ts';
import { HISTORY_BLOCKS } from '../config.ts';
import type { BlockExercise, BlockRecord, Db, LedgerEntry, Phase } from '../types.ts';
import type { SwapRecord } from './choices.ts';
import { loadSwaps, plannedAtEnd, plannedEver } from './choices.ts';

function num(value: unknown): number {
  return Number(value);
}
function numOrNull(value: unknown): number | null {
  return value === null || value === undefined ? null : Number(value);
}

/**
 * The user's most recent `blocks` blocks, newest first, each with its exercises ordered by day
 * and slot. bigint ids come back from pg as strings, so every number is converted.
 */
export async function loadBlockHistory(db: Db, userId: string, { blocks = HISTORY_BLOCKS }: { blocks?: number } = {}): Promise<BlockRecord[]> {
  const headers = await db.query('SELECT id, number, phase, source, from_date, to_date FROM blocks WHERE user_id = $1 ORDER BY number DESC LIMIT $2', [userId, blocks]);
  const records: BlockRecord[] = (headers.rows as Pick<BlocksRow, 'id' | 'number' | 'phase' | 'source' | 'from_date' | 'to_date'>[]).map((r) => ({
    id: num(r.id),
    number: num(r.number),
    phase: String(r.phase) as Phase,
    source: String(r.source) as 'coach' | 'legacy',
    fromDate: String(r.from_date),
    toDate: String(r.to_date),
    exercises: [],
  }));
  if (records.length === 0) return records;

  const byId = new Map(records.map((b) => [b.id, b]));
  const rows = await db.query(
    `SELECT block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s
     FROM block_exercises WHERE block_id = ANY($1::bigint[]) ORDER BY block_id, day_index, slot_index`,
    [records.map((b) => b.id)],
  );
  for (const r of rows.rows as Pick<BlockExercisesRow, 'block_id' | 'day_index' | 'slot_index' | 'exercise_id' | 'role' | 'pattern' | 'sets' | 'rep_min' | 'rep_max' | 'rest_s'>[]) {
    const exercise: BlockExercise = {
      dayIndex: num(r.day_index),
      slotIndex: num(r.slot_index),
      exerciseId: String(r.exercise_id),
      role: String(r.role),
      pattern: String(r.pattern),
      sets: num(r.sets),
      repMin: numOrNull(r.rep_min),
      repMax: numOrNull(r.rep_max),
      restSeconds: numOrNull(r.rest_s),
    };
    byId.get(num(r.block_id))?.exercises.push(exercise);
  }
  return applySwapsToHistory(
    records,
    await loadSwaps(
      db,
      userId,
      records.map((b) => b.id),
    ),
  );
}

/**
 * The blocks as they were planned at their end: a slot with an open swap holds the replacement, and every
 * exercise a slot planned earlier in the block (the saved one swapped away, a replacement swapped again)
 * is kept in `alsoPlanned`, so the ledger counts it as used. Blocks without a swap are returned unchanged.
 */
function applySwapsToHistory(history: readonly BlockRecord[], swaps: readonly SwapRecord[]): BlockRecord[] {
  return history.map((block) => {
    if (!swaps.some((w) => w.blockId === block.id)) return block;
    const alsoPlanned: BlockExercise[] = [];
    const exercises = block.exercises.map((e) => {
      const slot = { blockId: block.id, dayIndex: e.dayIndex, slotIndex: e.slotIndex, exerciseId: e.exerciseId };
      const end = plannedAtEnd(swaps, slot);
      for (const id of plannedEver(swaps, slot)) if (id !== end) alsoPlanned.push({ ...e, exerciseId: id });
      return end === e.exerciseId ? e : { ...e, exerciseId: end };
    });
    return { ...block, exercises, ...(alsoPlanned.length > 0 ? { alsoPlanned } : {}) };
  });
}

/** Every exercise the block planned at some time: the slots at the end, then the ones swapped away. */
const plannedIn = (block: BlockRecord): BlockExercise[] => [...block.exercises, ...(block.alsoPlanned ?? [])];

/** Per exercise: which blocks used it (planned at any time in the block, a swap included), the current streak, and the slot it last filled. */
export function exerciseLedger(history: readonly BlockRecord[]): Record<string, LedgerEntry> {
  const out: Record<string, LedgerEntry> = {};
  history.forEach((block) => {
    const seen = new Set<string>();
    for (const e of plannedIn(block)) {
      if (seen.has(e.exerciseId)) continue;
      seen.add(e.exerciseId);
      const entry = out[e.exerciseId];
      if (entry) {
        entry.blocksUsed.push(block.number);
      } else {
        out[e.exerciseId] = {
          blocksUsed: [block.number],
          consecutive: 0,
          lastBlock: block.number,
          lastRole: e.role,
          lastPattern: e.pattern,
        };
      }
    }
  });
  for (const [id, entry] of Object.entries(out)) {
    let streak = 0;
    for (const block of history) {
      if (!plannedIn(block).some((e) => e.exerciseId === id)) break;
      streak += 1;
    }
    entry.consecutive = streak;
  }
  return out;
}

/**
 * `${dayIndex}:${slotIndex}` to the exercise the newest `coach` block used there at its end (a swapped slot: the replacement). Legacy
 * blocks have a different day layout, so they never produce anchors.
 */
export function lastBlockSlots(history: readonly BlockRecord[]): Record<string, string> {
  const newest = history.find((b) => b.source === 'coach');
  const out: Record<string, string> = {};
  for (const e of newest?.exercises ?? []) out[`${e.dayIndex}:${e.slotIndex}`] = e.exerciseId;
  return out;
}

/** Phases of the history, newest first. */
export function phaseHistory(history: readonly BlockRecord[]): Phase[] {
  return history.map((b) => b.phase);
}

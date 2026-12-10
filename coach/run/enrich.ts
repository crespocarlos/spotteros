import type { Queryable } from '../../lib/db/client.ts';
import { loadExclusions, loadPreferences } from '../history/choices.ts';
import { loadBlockHistory } from '../history/ledger.ts';
import { parsePrescription, parseRestSeconds, resolveExerciseId } from '../history/legacy.ts';
import { historyContext, needsStableMains, slotKey } from '../select/candidates.ts';
import type { SwapContext } from '../select/swapOptions.ts';
import { optionsForSlot } from '../select/swapOptions.ts';
import type { BankEntry, Db, Phase, Role } from '../types.ts';
import { loadProfile } from './run.ts';
import { optionExercise } from './schedule.ts';

// A schedule saved before the coach wrote slots (a legacy "Workout N", or a coach block from before migration 013)
// has no `block_id`, no `day_index`/`slot_index` and no `swapOptions`, so the app can neither swap nor, for an
// exercise without `id`, rate it. Enrichment adds exactly those fields to the saved content and changes nothing else.

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIndex = (v: unknown): v is number => Number.isInteger(v);

const exercisesOf = (content: Rec): Rec[][] => (Array.isArray(content.days) ? content.days : []).map((d) => (isRec(d) && Array.isArray(d.exercises) ? d.exercises.filter(isRec) : []));

/** Whether some exercises store `day_index`/`slot_index` and others do not: stored indexes and positions could collide. */
function partlyIndexed(content: Rec): boolean {
  const all = exercisesOf(content).flat();
  return (['day_index', 'slot_index'] as const).some((field) => {
    const stored = all.filter((e) => isIndex(e[field])).length;
    return stored > 0 && stored < all.length;
  });
}

/** Whether a saved schedule lacks what a new block carries: a `block_id`, or `day_index` on any exercise. */
export function needsEnrichment(content: unknown): boolean {
  if (!isRec(content) || !Array.isArray(content.days)) return false;
  return typeof content.block_id !== 'number' || exercisesOf(content).some((day) => day.some((e) => !isIndex(e.day_index)));
}

/** One slot of the content as its `block_exercises` row would hold it; only exercises whose id is known (stored or resolved). */
export interface ContentSlot {
  dayIndex: number;
  slotIndex: number;
  exerciseId: string;
  role: Role;
  pattern: string;
  sets: number;
  repMin: number | null;
  repMax: number | null;
  restSeconds: number | null;
}

/** The exercise's id: the stored one, else its name resolved through the bank's names and aliases (the app's map); null when neither. */
function idOf(e: Rec, bank: readonly BankEntry[]): string | null {
  if (typeof e.id === 'string' && e.id !== '') return e.id;
  return typeof e.name === 'string' ? resolveExerciseId(bank, e.name) : null;
}

/**
 * The slots of the content with an id, at their stored `day_index`/`slot_index` or, without them, their position
 * (`days[i].exercises[j]`, the convention new blocks use). Role and pattern are the bank's (the first role, as the
 * legacy backfill writes them); sets, reps and rest come from the exercise's numbers or its prescription text.
 */
export function contentSlots(content: Rec, bank: readonly BankEntry[]): ContentSlot[] {
  const byId = new Map(bank.map((e) => [e.id, e]));
  return exercisesOf(content).flatMap((day, i) =>
    day.flatMap((e, j): ContentSlot[] => {
      const id = idOf(e, bank);
      const entry = id ? byId.get(id) : undefined;
      if (!id || !entry) return [];
      const p = parsePrescription(typeof e.prescription === 'string' ? e.prescription : '');
      const num = (v: unknown, fallback: number | null) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);
      return [
        {
          dayIndex: isIndex(e.day_index) ? e.day_index : i,
          slotIndex: isIndex(e.slot_index) ? e.slot_index : j,
          exerciseId: id,
          role: entry.roles[0] ?? 'accessory',
          pattern: entry.pattern,
          sets: num(e.sets, p.sets) ?? p.sets,
          repMin: num(e.rep_min, p.repMin),
          repMax: num(e.rep_max, p.repMax),
          restSeconds: num(e.rest_s, typeof e.rest === 'string' ? parseRestSeconds(e.rest) : null),
        },
      ];
    }),
  );
}

/**
 * The saved content with what a new block carries, and nothing else changed: `block_id`, and on every exercise its
 * `day_index`/`slot_index` (kept when present, else its position), its `id` when the name resolves, and `swapOptions`
 * (kept when present; `optionsForSlot` sized for `phase`, or empty for an exercise without an id). `slots` gives the
 * role and pattern of each slot (its `block_exercises` row). Null when nothing is missing (`needsEnrichment`).
 */
export function enrichSchedule({
  content,
  blockId,
  phase,
  slots,
  bank,
  context,
  equipmentLabels,
}: {
  content: unknown;
  blockId: number;
  phase: Phase;
  slots: readonly Pick<ContentSlot, 'dayIndex' | 'slotIndex' | 'role' | 'pattern'>[];
  bank: readonly BankEntry[];
  context: SwapContext;
  equipmentLabels: Readonly<Record<string, string>>;
}): Rec | null {
  if (!isRec(content) || !needsEnrichment(content)) return null;
  const byId = new Map(bank.map((e) => [e.id, e]));
  const ctx = historyContext(context.history, context.preferences);
  const days = (content.days as unknown[]).map((day, i) => {
    if (!isRec(day) || !Array.isArray(day.exercises)) return day;
    const exercises = day.exercises as unknown[];
    const onDay = new Set(exercises.flatMap((e) => (isRec(e) ? [idOf(e, bank) ?? ''] : [])).filter(Boolean));
    return {
      ...day,
      exercises: exercises.map((e, j) => {
        if (!isRec(e)) return e;
        const dayIndex = isIndex(e.day_index) ? e.day_index : i;
        const slotIndex = isIndex(e.slot_index) ? e.slot_index : j;
        const id = idOf(e, bank);
        const entry = id ? byId.get(id) : undefined;
        const out: Rec = { ...e, day_index: dayIndex, slot_index: slotIndex };
        if (id && entry) out.id = id;
        if (!Array.isArray(e.swapOptions)) {
          const slot = slots.find((s) => s.dayIndex === dayIndex && s.slotIndex === slotIndex);
          const sets = parsePrescription(typeof e.prescription === 'string' ? e.prescription : '').sets;
          const key = slotKey(dayIndex, slotIndex);
          out.swapOptions = entry
            ? optionsForSlot({ slot: { key, current: entry, pattern: slot?.pattern ?? entry.pattern, role: slot?.role ?? entry.roles[0] ?? 'accessory', onDay }, bank, context, ctx, byId }).map(
                (option) => optionExercise({ option, slot: { slot: slotIndex, sets: typeof e.sets === 'number' ? e.sets : sets }, dayIndex, phase, profile: context.profile, equipmentLabels }),
              )
            : [];
        }
        return out;
      }),
    };
  });
  return { ...content, days, block_id: blockId };
}

/** What enrichment did for one person. */
export type EnrichOutcome =
  /** Nothing was missing: nothing written. */
  | { status: 'unchanged' }
  /** The content was (or, in a dry run, would be) updated; `insertedBlock` when a `blocks` row was added for it. */
  | { status: 'enriched'; title: string; blockId: number | null; insertedBlock: boolean; unresolved: string[] }
  /** Enrichment cannot be done safely (the title's block row differs from the content, no imported history, indexes
   * stored on only some exercises, ...): nothing written. */
  | { status: 'refused'; reason: string };

const sameSlots = (a: readonly ContentSlot[], b: readonly Pick<ContentSlot, 'dayIndex' | 'slotIndex' | 'exerciseId'>[]): boolean => {
  const key = (s: Pick<ContentSlot, 'dayIndex' | 'slotIndex' | 'exerciseId'>) => `${s.dayIndex}:${s.slotIndex}:${s.exerciseId}`;
  const left = new Set(a.map(key));
  return a.length === b.length && left.size === a.length && b.every((s) => left.has(key(s)));
};

/**
 * Enrich one person's saved schedule (`enrichSchedule`). Only the `blocks` row whose `number` is the title's
 * `Workout N` counts. When it exists, its `block_exercises` must equal the content's slots (same `day_index`,
 * `slot_index` and id for every resolved exercise) and a stored `block_id` must be its id; otherwise nothing is
 * written and the outcome is `refused`. When none exists (and the content names no block), a `legacy` block is
 * inserted with status `active` (every other active block archived, as `saveBlock` does), the title's number, the
 * content's dates and its `block_exercises`, in the same transaction as the content update; only when the person
 * already has a `blocks` row (imported history), else `refused`, so `buildForUser` still asks for `backfill:blocks`.
 * A schedule whose `day_index`/`slot_index` are stored on only some exercises is `refused`. The update is `WHERE content = <the content read>`, so a schedule replaced
 * meanwhile is left alone (the insert rolls back and this throws). `dryRun` reads only.
 */
export async function enrichForUser(
  db: Db,
  { userId, person, equipmentLabels, bank, dryRun = false }: { userId: string; person: string; equipmentLabels: Readonly<Record<string, string>>; bank: readonly BankEntry[]; dryRun?: boolean },
): Promise<EnrichOutcome> {
  const stored = await db.query('SELECT content FROM schedules WHERE user_id = $1', [userId]);
  const raw = stored.rows[0]?.content;
  if (typeof raw !== 'string') return { status: 'unchanged' };
  let content: unknown;
  try {
    content = JSON.parse(raw);
  } catch {
    return { status: 'refused', reason: 'the saved schedule is not JSON' };
  }
  if (!isRec(content) || !needsEnrichment(content)) return { status: 'unchanged' };
  const title = typeof content.title === 'string' ? content.title : '';
  const number = /^Workout (\d+)$/.exec(title.trim())?.[1];
  if (!number) return { status: 'refused', reason: `the title "${title}" names no block number` };
  const { from_date: fromDate, to_date: toDate } = content;
  if (typeof fromDate !== 'string' || typeof toDate !== 'string') return { status: 'refused', reason: 'the saved schedule has no dates' };

  if (partlyIndexed(content)) return { status: 'refused', reason: 'only some exercises of the saved schedule have day_index and slot_index' };

  const slots = contentSlots(content, bank);
  const unresolved = exercisesOf(content)
    .flat()
    .filter((e) => idOf(e, bank) === null)
    .map((e) => String(e.name ?? ''));
  const found = await db.query('SELECT id::int AS id, phase FROM blocks WHERE user_id = $1 AND number = $2', [userId, Number(number)]);
  const row = found.rows[0];
  const storedBlockId = typeof content.block_id === 'number' ? content.block_id : null;
  let blockId: number | null = null;
  let phase: Phase = 'volume';
  let roles: readonly Pick<ContentSlot, 'dayIndex' | 'slotIndex' | 'role' | 'pattern'>[] = slots;
  if (row) {
    blockId = Number(row.id);
    phase = String(row.phase) as Phase;
    if (storedBlockId !== null && storedBlockId !== blockId) return { status: 'refused', reason: `the schedule names block ${storedBlockId}, but block ${number} is ${blockId}` };
    const rows = await db.query('SELECT day_index, slot_index, exercise_id, role, pattern FROM block_exercises WHERE block_id = $1', [blockId]);
    const saved = rows.rows.map((r) => ({
      dayIndex: Number(r.day_index),
      slotIndex: Number(r.slot_index),
      exerciseId: String(r.exercise_id),
      role: String(r.role) as Role,
      pattern: String(r.pattern),
    }));
    if (!sameSlots(slots, saved)) return { status: 'refused', reason: `block ${number} holds other exercises than the saved schedule` };
    roles = saved;
  } else if (storedBlockId !== null) {
    return { status: 'refused', reason: `the schedule names block ${storedBlockId}, which is not block ${number}` };
  } else {
    // A legacy block row would end the backfill-first guard of `buildForUser` (the next block would be numbered
    // from this one block alone): insert one only beside history that was already imported.
    const imported = await db.query('SELECT 1 FROM blocks WHERE user_id = $1 LIMIT 1', [userId]);
    if (imported.rows.length === 0) return { status: 'refused', reason: 'history not imported; run backfill:blocks first' };
  }

  const { profile } = await loadProfile(db, userId, person);
  const preferences = await loadPreferences(db, userId, bank);
  const excluded = new Set((await loadExclusions(db, userId)).map((x) => x.exerciseId));
  const context: SwapContext = { profile, history: await loadBlockHistory(db, userId), dropCandidates: excluded, stableMains: needsStableMains(profile), preferences };
  const enrich = (id: number) => {
    const next = enrichSchedule({ content, blockId: id, phase, slots: roles, bank, context, equipmentLabels });
    if (!next) throw new Error('nothing to enrich');
    return next;
  };
  const outcome = (id: number | null, insertedBlock: boolean): EnrichOutcome => ({ status: 'enriched', title, blockId: id, insertedBlock, unresolved });
  if (dryRun) {
    enrich(blockId ?? 0);
    return outcome(blockId, blockId === null);
  }
  return db.tx(async (c: Queryable) => {
    let id = blockId;
    if (id === null) {
      // As `saveBlock` does: the block the live schedule names is the one active block.
      await c.query("UPDATE blocks SET status = 'archived' WHERE user_id = $1 AND status = 'active'", [userId]);
      const header = await c.query("INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source) VALUES ($1, $2, 'volume', $3, $4, 'active', 'legacy') RETURNING id::int AS id", [
        userId,
        Number(number),
        fromDate,
        toDate,
      ]);
      id = Number(header.rows[0]?.id);
      for (const s of slots) {
        await c.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
          id,
          s.dayIndex,
          s.slotIndex,
          s.exerciseId,
          s.role,
          s.pattern,
          s.sets,
          s.repMin,
          s.repMax,
          s.restSeconds,
        ]);
      }
    }
    const updated = await c.query('UPDATE schedules SET content = $1 WHERE user_id = $2 AND content = $3', [JSON.stringify(enrich(id)), userId, raw]);
    if (updated.rowCount !== 1) throw new Error('the schedule changed while it was being enriched; the next run tries again');
    return outcome(id, blockId === null);
  });
}

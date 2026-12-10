import { normalizeName } from '../../scripts/exercises/validate.ts';
import type { BankEntry, Db } from '../types.ts';

interface LegacyExercise {
  name: string;
  prescription: string;
  rest: string;
  machine?: string;
  cues?: string;
  youtubeUrl?: string;
  muscleGroups: string[];
}

interface LegacyDay {
  title: string;
  exercises: LegacyExercise[];
}

export interface LegacyBlock {
  number: number;
  fromDate: string;
  toDate: string;
  days: LegacyDay[];
}

/**
 * Parse the markdown dialect of `current_schedule.md` and `past_workouts.md` into blocks,
 * in file order. A `## Workout N` line starts a block; `---` separators and `coach_brief:`
 * lines are read and ignored.
 */
export function parseLegacyBlocks(markdown: string): LegacyBlock[] {
  const blocks: LegacyBlock[] = [];
  let block: LegacyBlock | null = null;
  let day: LegacyDay | null = null;
  let exercise: LegacyExercise | null = null;

  for (const raw of markdown.split('\n')) {
    const line = raw.trimEnd();
    const trimmed = line.trim();
    const heading = /^## Workout (\d+)\b/.exec(line);
    if (heading) {
      block = { number: Number(heading[1]), fromDate: '', toDate: '', days: [] };
      blocks.push(block);
      day = null;
      exercise = null;
    } else if (!block) {
      // Text before the first "## Workout N" heading belongs to no block: skip it.
    } else if (line.startsWith('From:')) {
      block.fromDate = line.slice(5).trim();
    } else if (line.startsWith('To:')) {
      block.toDate = line.slice(3).trim();
    } else if (line.startsWith('### ')) {
      day = { title: line.slice(4).trim(), exercises: [] };
      block.days.push(day);
      exercise = null;
    } else if (line.startsWith(' - ') && day) {
      const rest = line.slice(3);
      const colon = rest.indexOf(':');
      exercise = {
        name: (colon === -1 ? rest : rest.slice(0, colon)).trim(),
        prescription: colon === -1 ? '' : rest.slice(colon + 1).trim(),
        rest: '',
        muscleGroups: [],
      };
      day.exercises.push(exercise);
    } else if (exercise && trimmed.startsWith('rest:')) {
      exercise.rest = trimmed.slice(5).trim();
    } else if (exercise && trimmed.startsWith('machine:')) {
      exercise.machine = trimmed.slice(8).trim();
    } else if (exercise && trimmed.startsWith('cues:')) {
      exercise.cues = trimmed.slice(5).trim();
    } else if (exercise && trimmed.startsWith('youtube:')) {
      exercise.youtubeUrl = trimmed.slice(8).trim();
    } else if (exercise && trimmed.startsWith('muscle_groups:')) {
      exercise.muscleGroups = trimmed
        .slice(14)
        .trim()
        .replace(/^\[|\]$/g, '')
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
    }
  }
  return blocks;
}

export interface Prescription {
  sets: number;
  repMin: number | null;
  repMax: number | null;
}

const TIMED = /\d+\s*(?:seconds?|secs?|s)\b/i;

/**
 * `4 / 6 to 8` is 4, 6, 8; `3 / 12` is 3, 12, 12; `2 + D / 8` ignores the drop set; max-effort
 * (`máximo`, `max`) and timed work (`20 seconds`) have no rep range. Anything else: sets from a
 * leading integer (default 3) and no reps.
 */
export function parsePrescription(text: string): Prescription {
  const slash = text.indexOf('/');
  const left = slash === -1 ? text : text.slice(0, slash);
  const right = slash === -1 ? '' : text.slice(slash + 1);
  const sets = Number(/^\s*(\d+)/.exec(left)?.[1] ?? 3);
  if (TIMED.test(right)) return { sets, repMin: null, repMax: null };
  const range = /(\d+)\s*(?:to|-|–)\s*(\d+)/i.exec(right);
  if (range) return { sets, repMin: Number(range[1]), repMax: Number(range[2]) };
  const single = /^\s*(\d+)/.exec(right);
  if (single) return { sets, repMin: Number(single[1]), repMax: Number(single[1]) };
  return { sets, repMin: null, repMax: null };
}

/** `rest: 90s` or `rest: 2 min` in seconds, or null when it cannot be read. */
export function parseRestSeconds(text: string): number | null {
  const min = /^(\d+(?:\.\d+)?)\s*(?:min|m)\b/i.exec(text.trim());
  if (min) return Math.round(Number(min[1]) * 60);
  const sec = /^(\d+)\s*(?:s|sec|seconds?)?\b/i.exec(text.trim());
  return sec ? Number(sec[1]) : null;
}

const indexCache = new WeakMap<readonly BankEntry[], Map<string, string | null>>();

function nameIndex(bank: readonly BankEntry[]): Map<string, string | null> {
  const cached = indexCache.get(bank);
  if (cached) return cached;
  const index = new Map<string, string | null>();
  for (const entry of bank) {
    for (const label of [entry.name, ...entry.aliases]) {
      const key = normalizeName(label);
      const existing = index.get(key);
      // A name that belongs to two different entries is ambiguous: refuse to guess.
      index.set(key, existing === undefined || existing === entry.id ? entry.id : null);
    }
  }
  indexCache.set(bank, index);
  return index;
}

/** The bank id for a name or alias, or null when it is unknown or ambiguous. */
export function resolveExerciseId(bank: readonly BankEntry[], name: string): string | null {
  return nameIndex(bank).get(normalizeName(name)) ?? null;
}

interface PlannedExercise {
  dayIndex: number;
  slotIndex: number;
  exerciseId: string;
  role: string;
  pattern: string;
  sets: number;
  repMin: number | null;
  repMax: number | null;
  restSeconds: number | null;
}

export interface PlannedBlock {
  number: number;
  fromDate: string;
  toDate: string;
  exercises: PlannedExercise[];
}

export interface BackfillPlan {
  inserts: PlannedBlock[];
  skipped: { number: number; reason: string }[];
  unresolved: { block: number; name: string }[];
}

/**
 * Turn parsed legacy blocks into inserts. Duplicate block numbers keep the block with the
 * latest `From:` date (ties keep the earlier one in the input order). `existingNumbers` are
 * blocks already stored with exercises; they are skipped. Names that do not resolve to a
 * bank entry are reported and left out of the block.
 */
export function planBackfill({ blocks, bank, existingNumbers }: { blocks: readonly LegacyBlock[]; bank: readonly BankEntry[]; existingNumbers: readonly number[] }): BackfillPlan {
  const skipped: BackfillPlan['skipped'] = [];
  const keep = new Map<number, LegacyBlock>();
  for (const block of blocks) {
    const current = keep.get(block.number);
    if (!current) {
      keep.set(block.number, block);
    } else if (block.fromDate > current.fromDate) {
      skipped.push({ number: block.number, reason: `duplicate; kept the block from ${block.fromDate} over ${current.fromDate}` });
      keep.set(block.number, block);
    } else {
      skipped.push({ number: block.number, reason: `duplicate; kept the block from ${current.fromDate} over ${block.fromDate}` });
    }
  }

  const byId = new Map(bank.map((e) => [e.id, e]));
  const existing = new Set(existingNumbers);
  const inserts: PlannedBlock[] = [];
  const unresolved: BackfillPlan['unresolved'] = [];
  for (const block of [...keep.values()].sort((a, b) => a.number - b.number)) {
    if (existing.has(block.number)) {
      skipped.push({ number: block.number, reason: 'already imported' });
      continue;
    }
    const exercises: PlannedExercise[] = [];
    block.days.forEach((day, dayIndex) => {
      day.exercises.forEach((ex, slotIndex) => {
        const id = resolveExerciseId(bank, ex.name);
        const entry = id ? byId.get(id) : undefined;
        if (!id || !entry) {
          unresolved.push({ block: block.number, name: ex.name });
          return;
        }
        const p = parsePrescription(ex.prescription);
        exercises.push({
          dayIndex,
          slotIndex,
          exerciseId: id,
          role: entry.roles[0] ?? 'accessory',
          pattern: entry.pattern,
          sets: p.sets,
          repMin: p.repMin,
          repMax: p.repMax,
          restSeconds: parseRestSeconds(ex.rest),
        });
      });
    });
    if (exercises.length === 0) {
      skipped.push({ number: block.number, reason: 'no resolvable exercises' });
      continue;
    }
    inserts.push({ number: block.number, fromDate: block.fromDate, toDate: block.toDate, exercises });
  }
  return { inserts, skipped, unresolved };
}

/** Block numbers missing between the lowest and highest number present. */
export function missingNumbers(numbers: readonly number[]): number[] {
  if (numbers.length === 0) return [];
  const have = new Set(numbers);
  const out: number[] = [];
  for (let n = Math.min(...numbers); n <= Math.max(...numbers); n++) if (!have.has(n)) out.push(n);
  return out;
}

/** Numbers of the user's blocks that already have at least one exercise row. Read-only. */
export async function existingBlockNumbers(db: Db, userId: string): Promise<number[]> {
  const r = await db.query('SELECT number FROM blocks WHERE user_id = $1 AND EXISTS (SELECT 1 FROM block_exercises WHERE block_id = blocks.id)', [userId]);
  return r.rows.map((row) => Number(row.number));
}

/**
 * Insert each planned block as an archived `legacy` block with phase `volume` (history has no
 * phase). A block and its exercises are written in one transaction, so a crash cannot leave an
 * empty block. An empty `legacy` block with the same number (from an older run) is replaced.
 * Blocks written before a failure stay, and a re-run resumes with the rest.
 */
export async function insertBackfill(db: Db, userId: string, blocks: readonly PlannedBlock[], createdAt: string): Promise<void> {
  for (const block of blocks) {
    await db.tx(async (c) => {
      await c.query("DELETE FROM blocks WHERE user_id = $1 AND number = $2 AND source = 'legacy' AND NOT EXISTS (SELECT 1 FROM block_exercises WHERE block_id = blocks.id)", [userId, block.number]);
      const header = await c.query(
        "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, $2, 'volume', $3, $4, 'archived', 'legacy', $5) RETURNING id",
        [userId, block.number, block.fromDate, block.toDate, createdAt],
      );
      const blockId = Number(header.rows[0]?.id);
      for (const e of block.exercises) {
        await c.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
          blockId,
          e.dayIndex,
          e.slotIndex,
          e.exerciseId,
          e.role,
          e.pattern,
          e.sets,
          e.repMin,
          e.repMax,
          e.restSeconds,
        ]);
      }
    });
  }
}

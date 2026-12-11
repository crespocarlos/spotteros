import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { asUser } from '../db/testing/auth-stub.ts';
import type { ScratchDb } from '../db/testing/scratch.ts';
import { shortId } from '../lib/identity/resolve.ts';
import { loadBank } from './bank.ts';
import { parseLegacyBlocks } from './fixtures/legacy/parse.ts';
import { parsePrescription, parseRestSeconds, resolveExerciseId } from './history/legacy.ts';
import type { ModelClient, ModelRequest } from './model/llm.ts';
import type { Db } from './types.ts';

export const PROFILE = {
  experience: 'intermediate',
  goal: 'powerbuilding',
  days_min: 3,
  days_max: 3,
  session_minutes: 60,
  equipment: ['dumbbells', 'barbell', 'adjustable_bench', 'cable_system', 'leg_press', 'leg_curl', 'floor_mat', 'pulldown_machine', 'machine_row', 'smith_machine', 'lateral_raise_machine'],
};

/**
 * A submitted profile, saved the way the app saves it: `public.save_profile('submit', ...)` called as
 * the person (so the real validation runs). The person must already be in `allowed_users`, bound and
 * not removed.
 */
export async function insertProfile(db: ScratchDb, userId: string, profile: Record<string, unknown>): Promise<void> {
  const { rows } = await asUser(db, userId, (c) => c.query("SELECT public.save_profile('submit', $1::jsonb) AS r", [JSON.stringify(profile)]));
  assert.deepEqual(rows[0]?.r, { ok: true });
}

/** A stable `allowed_users.id` for a test person called `name`, so a test can refer to them before and after `seedPerson`. */
export function personIdOf(name: string): string {
  const h = createHash('sha1').update(`test-person:${name}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The short id (`shortId`) the run summary, the alert and the logs show for the test person `name`. */
export const personOf = (name: string): string => shortId(personIdOf(name));

/**
 * The blocks of `fixtures/legacy/past_workouts.md` (19, 21 and 22) as archived `legacy` blocks with phase `volume`,
 * the way the original deployment's history was stored. Block 21 is in the file twice: the one with the later
 * `From:` is kept. Throws on a name the bank does not resolve.
 */
export async function insertLegacyBlocks(db: Db, userId: string): Promise<void> {
  const bank = loadBank();
  const byId = new Map(bank.map((e) => [e.id, e]));
  const latest = new Map<number, ReturnType<typeof parseLegacyBlocks>[number]>();
  for (const block of parseLegacyBlocks(readFileSync(new URL('./fixtures/legacy/past_workouts.md', import.meta.url), 'utf8'))) {
    const kept = latest.get(block.number);
    if (!kept || block.fromDate > kept.fromDate) latest.set(block.number, block);
  }
  for (const block of [...latest.values()].sort((a, b) => a.number - b.number)) {
    const header = await db.query(
      "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, $2, 'volume', $3, $4, 'archived', 'legacy', 'now') RETURNING id::int AS id",
      [userId, block.number, block.fromDate, block.toDate],
    );
    for (const [dayIndex, day] of block.days.entries()) {
      for (const [slotIndex, ex] of day.exercises.entries()) {
        const id = resolveExerciseId(bank, ex.name);
        const entry = id ? byId.get(id) : undefined;
        if (!id || !entry) throw new Error(`the legacy fixture names "${ex.name}", which the bank does not resolve`);
        const p = parsePrescription(ex.prescription);
        await db.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)', [
          header.rows[0]?.id,
          dayIndex,
          slotIndex,
          id,
          entry.roles[0] ?? 'accessory',
          entry.pattern,
          p.sets,
          p.repMin,
          p.repMax,
          parseRestSeconds(ex.rest),
        ]);
      }
    }
  }
}

/** A person for tests: enrolled and bound, with an optional profile and the legacy blocks (22 is the highest). Their id is `personIdOf(name)`. */
export async function seedPerson(
  db: ScratchDb,
  {
    name,
    userId,
    profile = PROFILE,
    legacy = true,
    schedule = null,
    removed = false,
  }: {
    name: string;
    userId: string;
    profile?: Record<string, unknown> | null;
    legacy?: boolean;
    /** The live schedule: its end date, or null for none. */
    schedule?: { toDate: string } | null;
    removed?: boolean;
  },
): Promise<void> {
  await db.query('INSERT INTO allowed_users (id, name, email, user_id, enrolled_at) VALUES ($1, $2, $3, $4, $5)', [personIdOf(name), name, `${name}@example.com`, userId, 'now']);
  if (profile) {
    await insertProfile(db, userId, profile);
  }
  if (removed) await db.query("UPDATE allowed_users SET removed_at = '2026-01-01' WHERE id = $1", [personIdOf(name)]);
  if (legacy) await insertLegacyBlocks(db, userId);
  if (schedule) {
    await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, \'{"title":"Workout 22"}\', \'2026-01-01\', $2)', [userId, schedule.toDate]);
  }
}

/** The equipment of the gym in the synthetic legacy fixture: every legacy exercise of Workout 27 fits it. */
export const LEGACY_PROFILE = {
  ...PROFILE,
  equipment: [
    'dumbbells',
    'barbell',
    'ez_bar',
    'adjustable_bench',
    'cable_system',
    'cable_crossover',
    'pec_deck',
    'leg_press',
    'leg_extension',
    'leg_curl',
    'smith_machine',
    'squat_rack',
    'machine_shoulder_press',
    'pulldown_machine',
    'machine_row',
    'preacher_curl',
    'lateral_raise_machine',
    'back_extension_bench',
    'stability_ball',
    'ab_wheel',
    'floor_mat',
  ],
};

/**
 * A schedule as a writer from before migration 005 saved it (the synthetic "Workout 27", from
 * `fixtures/legacy/frozen/current_schedule.md`): names, prescriptions, rest and muscles, but no `id`, no
 * `day_index`/`slot_index`, no `swapOptions` and no `block_id`. `extra` names are appended to the first day
 * (a name the bank does not know stays without an id).
 */
export function legacySchedule(extra: readonly string[] = []): { title: string; from_date: string; to_date: string; days: { title: string; exercises: Record<string, unknown>[] }[] } {
  const [block] = parseLegacyBlocks(readFileSync(new URL('./fixtures/legacy/frozen/current_schedule.md', import.meta.url), 'utf8'));
  if (!block) throw new Error('the frozen current schedule has no block');
  const days = block.days.map((d) => ({
    title: d.title,
    exercises: d.exercises.map((e) => ({
      name: e.name,
      prescription: e.prescription,
      rest: e.rest,
      ...(e.machine ? { machine: e.machine } : {}),
      ...(e.cues ? { cues: e.cues } : {}),
      muscle_groups: e.muscleGroups,
    })),
  }));
  for (const name of extra) days[0]?.exercises.push({ name, prescription: '3 / 10', rest: '60s', muscle_groups: [] });
  return { title: `Workout ${block.number}`, from_date: block.fromDate, to_date: block.toDate, days };
}

/** A model that answers every request with the first candidate of each slot and a brief per day. */
export function firstChoice(): { client: ModelClient; calls: ModelRequest[] } {
  const calls: ModelRequest[] = [];
  return {
    calls,
    client: {
      async createMessage(request) {
        calls.push(request);
        const props = (request.tool.input_schema as { properties: { choices: { properties: Record<string, { enum: string[] }> }; days: { items: { properties: { index: { enum: number[] } } } } } })
          .properties;
        return {
          toolInput: {
            days: props.days.items.properties.index.enum.map((index) => ({ index, coach_brief: 'Heavy lift first.' })),
            choices: Object.fromEntries(Object.entries(props.choices.properties).map(([k, v]) => [k, v.enum[0]])),
            coach_note: 'A note.',
            flags: [],
          },
          usage: { inputTokens: 10, outputTokens: 5 },
          stopReason: 'tool_use',
        };
      },
    },
  };
}

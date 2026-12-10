process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, mock, test } from 'node:test';
import type { ScratchDb } from '../../db/testing/scratch.ts';
import { parseSchedule } from '../../frontend/src/utils/scheduleGuard.ts';
import { loggingKind } from '../../lib/logging/kind.ts';
import { loadBank } from '../bank.ts';
import { MAX_SWAP_OPTIONS } from '../config.ts';
import { must } from '../fixtures.ts';
import { loadFacts } from '../history/facts.ts';
import { makeDb } from '../test-db.ts';
import { LEGACY_PROFILE, legacySchedule, personIdOf, personOf, seedPerson } from '../test-seed.ts';
import type { Db, Profile } from '../types.ts';
import { contentSlots, enrichForUser, enrichSchedule, needsEnrichment } from './enrich.ts';
import { buildForUser } from './run.ts';
import { loadEquipmentLabels } from './schedule.ts';

const bank = loadBank();
const byId = new Map(bank.map((e) => [e.id, e]));
const labels = loadEquipmentLabels();
const USER = '00000000-0000-4000-8000-0000000000f1';
const UNKNOWN = 'Mystery Move With No Bank Entry';
const profile = { ...LEGACY_PROFILE, avoid_equipment: [], injuries: [] } as Profile;
const context = { profile, history: [], dropCandidates: new Set<string>(), stableMains: false };

type Rec = Record<string, unknown>;
const enrichPure = (content: Rec, blockId = 41) => enrichSchedule({ content, blockId, phase: 'volume', slots: contentSlots(content, bank), bank, context, equipmentLabels: labels });

/** The content with the fields enrichment adds taken off again. */
function strip(content: Rec): Rec {
  const { block_id: _b, ...rest } = content;
  return {
    ...rest,
    days: (rest.days as Rec[]).map((d) => ({
      ...d,
      exercises: (d.exercises as Rec[]).map((e) => {
        const { id: _i, day_index: _d, slot_index: _s, swapOptions: _o, ...fields } = e;
        return fields;
      }),
    })),
  };
}

test('a legacy schedule gains block_id, ids, slot indexes and swap options, and nothing else changes', () => {
  const legacy = legacySchedule([UNKNOWN]);
  const before = structuredClone(legacy);
  assert.ok(needsEnrichment(legacy));
  const out = must(enrichPure(legacy), 'enriched');
  assert.deepEqual(legacy, before, 'the input is not mutated');
  assert.equal(out.block_id, 41);
  assert.deepEqual(strip(out), legacy, 'only the added fields differ');
  const days = out.days as { exercises: Rec[] }[];
  days.forEach((d, i) => {
    const onDay = new Set(d.exercises.map((e) => e.id));
    d.exercises.forEach((e, j) => {
      assert.equal(e.day_index, i);
      assert.equal(e.slot_index, j);
      const options = e.swapOptions as Rec[];
      assert.ok(Array.isArray(options));
      if (e.name === UNKNOWN) {
        assert.equal(e.id, undefined, 'an unknown name gets no id');
        assert.deepEqual(options, [], 'and no alternative');
        return;
      }
      assert.equal(typeof e.id, 'string');
      assert.ok(options.length <= MAX_SWAP_OPTIONS);
      const entry = must(byId.get(String(e.id)), String(e.id));
      for (const o of options) {
        assert.equal(o.day_index, i);
        assert.equal(o.slot_index, j);
        assert.ok(o.match === 'movement' || o.match === 'muscle');
        assert.ok(!onDay.has(o.id), `${String(o.id)} is already on day ${i}`);
        assert.equal(o.logging, loggingKind({ equipment: entry.equipment, id: entry.id }));
      }
    });
  });
  assert.ok(
    days.some((d) => d.exercises.some((e) => (e.swapOptions as Rec[]).length > 0)),
    'the owner gym leaves room for alternatives',
  );
});

test('a second run changes nothing, and the result passes the app guard with no repair', () => {
  const out = must(enrichPure(legacySchedule([UNKNOWN])), 'enriched');
  assert.equal(needsEnrichment(out), false);
  assert.equal(enrichPure(out), null);
  const warn = mock.method(console, 'warn', () => {});
  try {
    const parsed = parseSchedule(structuredClone(out));
    assert.equal(parsed.ok, true);
    assert.equal(warn.mock.callCount(), 0, 'nothing needed repairing');
    if (parsed.ok) assert.deepEqual(parsed.schedule, out);
  } finally {
    warn.mock.restore();
  }
});

test('stored ids, indexes and options are kept; only what is missing is added', () => {
  const legacy = legacySchedule();
  const first = must(legacy.days[0]?.exercises[0], 'first');
  first.id = 'incline-dumbbell-bench-press';
  first.swapOptions = [];
  const out = must(enrichPure(legacy), 'enriched');
  const e = (out.days as { exercises: Rec[] }[])[0]?.exercises[0];
  assert.deepEqual(e?.swapOptions, [], 'stored options stay');
  assert.equal(e?.id, 'incline-dumbbell-bench-press');
});

async function seed(db: ScratchDb, content: unknown = legacySchedule([UNKNOWN]), { legacy = true }: { legacy?: boolean } = {}): Promise<string> {
  await seedPerson(db, { name: 'owner', userId: USER, profile: LEGACY_PROFILE, legacy });
  const raw = JSON.stringify(content);
  await db.query('INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, $2, $3, $4)', [USER, raw, '2022-03-22', '2022-04-21']);
  return raw;
}

const snapshot = async (db: Db) => ({
  blocks: (await db.query('SELECT id::int AS id, number, phase, status, source, from_date, to_date FROM blocks ORDER BY id')).rows,
  exercises: (
    await db.query('SELECT block_id::int AS block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s FROM block_exercises ORDER BY block_id, day_index, slot_index')
  ).rows,
});
const content = async (db: Db): Promise<Rec> => JSON.parse(String((await db.query('SELECT content FROM schedules WHERE user_id = $1', [USER])).rows[0]?.content)) as Rec;
const run = (db: Db, dryRun = false) => enrichForUser(db, { userId: USER, person: personOf('owner'), equipmentLabels: labels, bank, dryRun });

test('no block row for the title: one legacy block is inserted with block_exercises equal to the content, in the same write; other blocks are untouched', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seed(db);
  const before = await snapshot(db);

  const outcome = await run(db);
  assert.equal(outcome.status, 'enriched');
  if (outcome.status !== 'enriched') return;
  assert.equal(outcome.insertedBlock, true);
  assert.deepEqual(outcome.unresolved, [UNKNOWN]);

  const after1 = await snapshot(db);
  const added = after1.blocks.filter((b) => !before.blocks.some((x) => x.id === b.id));
  assert.equal(added.length, 1);
  assert.deepEqual({ ...added[0], id: 0 }, { id: 0, number: 27, phase: 'volume', status: 'active', source: 'legacy', from_date: '2022-03-22', to_date: '2022-04-21' });
  assert.deepEqual(
    after1.exercises.filter((e) => e.block_id !== added[0]?.id),
    before.exercises,
    'no other block ledger changes',
  );
  assert.deepEqual(
    after1.blocks.filter((b) => b.id !== added[0]?.id),
    before.blocks,
  );

  const saved = await content(db);
  assert.equal(saved.block_id, added[0]?.id);
  const rows = after1.exercises.filter((e) => e.block_id === added[0]?.id).map((e) => `${e.day_index}:${e.slot_index}:${e.exercise_id}`);
  const fromContent = (saved.days as { exercises: Rec[] }[]).flatMap((d) => d.exercises.filter((e) => typeof e.id === 'string').map((e) => `${e.day_index}:${e.slot_index}:${e.id}`));
  assert.deepEqual(rows.sort(), fromContent.sort(), 'block_exercises equal the content');

  // Done means done: the next run neither writes nor reports.
  assert.deepEqual(await run(db), { status: 'unchanged' });
  assert.deepEqual(await snapshot(db), after1);
});

test('a dry run reports and writes nothing', async () => {
  const { db, close } = await makeDb();
  after(close);
  const raw = await seed(db);
  const before = await snapshot(db);
  const outcome = await run(db, true);
  assert.equal(outcome.status, 'enriched');
  assert.deepEqual(await snapshot(db), before);
  assert.equal(String((await db.query('SELECT content FROM schedules')).rows[0]?.content), raw);
});

test('a block row for the title whose exercises equal the content is used; one that differs is refused with nothing written', async () => {
  const { db, close } = await makeDb();
  after(close);
  const raw = await seed(db);
  const legacy = JSON.parse(raw) as Rec;
  const header = await db.query(
    "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source) VALUES ($1, 27, 'volume', '2022-03-22', '2022-04-21', 'active', 'legacy') RETURNING id::int AS id",
    [USER],
  );
  const blockId = Number(header.rows[0]?.id);
  const slots = contentSlots(legacy, bank);
  // One slot differs: refused.
  for (const [i, s] of slots.entries()) {
    await db.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets) VALUES ($1, $2, $3, $4, $5, $6, $7)', [
      blockId,
      s.dayIndex,
      s.slotIndex,
      i === 0 ? 'barbell-back-squat' : s.exerciseId,
      s.role,
      s.pattern,
      s.sets,
    ]);
  }
  const before = await snapshot(db);
  const refused = await run(db);
  assert.equal(refused.status, 'refused');
  assert.deepEqual(await snapshot(db), before);
  assert.equal(String((await db.query('SELECT content FROM schedules')).rows[0]?.content), raw, 'the content is not written');

  // Fixed: the same row is used, nothing is inserted.
  const first = must(slots[0], 'first slot');
  await db.query('UPDATE block_exercises SET exercise_id = $1 WHERE block_id = $2 AND day_index = $3 AND slot_index = $4', [first.exerciseId, blockId, first.dayIndex, first.slotIndex]);
  const fixed = await snapshot(db);
  const outcome = await run(db);
  assert.deepEqual(outcome.status === 'enriched' ? [outcome.blockId, outcome.insertedBlock] : outcome, [blockId, false]);
  assert.deepEqual(await snapshot(db), fixed, 'no block written');
  assert.equal((await content(db)).block_id, blockId);
});

test('a schedule that names another block than its title is refused', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seed(db, { ...legacySchedule(), block_id: 1 });
  const before = await snapshot(db);
  assert.equal((await run(db)).status, 'refused');
  assert.deepEqual(await snapshot(db), before);
});

test('facts: the same legacy sessions count planned against done only once the schedule is enriched', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seed(db, legacySchedule());
  const day = must(legacySchedule().days[0], 'day 1');
  const ids = contentSlots(legacySchedule(), bank)
    .filter((s) => s.dayIndex === 0)
    .map((s) => s.exerciseId);
  // Four logged workouts of day 1 that left out the second exercise: the app keys a legacy exercise by its bank id.
  for (const date of ['2022-03-23', '2022-03-30', '2022-04-06', '2022-04-13']) {
    await db.query('INSERT INTO sessions (workout, day, duration_seconds, logged_at, user_id, exercises_done) VALUES ($1, $2, $3, $4, $5, $6)', [
      'Workout 27',
      day.title,
      3600,
      `${date}T10:00:00Z`,
      USER,
      JSON.stringify(ids.filter((_, i) => i !== 1)),
    ]);
  }
  const opts = { daysMin: 3, sessionMinutes: 60, now: new Date('2022-04-19T09:00:00Z') };
  assert.deepEqual((await loadFacts(db, USER, opts)).skipRates, {}, 'without ids the legacy block says nothing about skipping');
  assert.equal((await run(db)).status, 'enriched');
  const rates = (await loadFacts(db, USER, opts)).skipRates;
  assert.equal(rates[must(ids[1], 'second')], 1, 'the left-out exercise is skipped every time');
  assert.equal(rates[must(ids[0], 'first')], 0);
});

test('no imported history: refused with nothing written, and buildForUser still asks for backfill:blocks', async () => {
  const { db, close } = await makeDb();
  after(close);
  const raw = await seed(db, legacySchedule(), { legacy: false });
  const before = await snapshot(db);
  const refused = { status: 'refused', reason: 'history not imported; run backfill:blocks first' };
  assert.deepEqual(await run(db), refused);
  assert.deepEqual(await run(db, true), refused, 'a dry run says the same');
  assert.deepEqual(await snapshot(db), before);
  assert.equal(String((await db.query('SELECT content FROM schedules')).rows[0]?.content), raw);
  await assert.rejects(
    buildForUser(db, { personId: personIdOf('owner'), fallbackOnly: true, model: 'm' }),
    new RegExp(`no imported blocks; run \`npm run backfill:blocks -- --user ${personOf('owner')} --dir <folder with their legacy history>\` first`),
  );
});

test('compare-and-set: a schedule replaced between the read and the update is left alone, and the inserted block rolls back', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seed(db);
  const before = await snapshot(db);
  const replaced = JSON.stringify({ ...legacySchedule(), title: 'Workout 28' });
  // Another writer saves a schedule after enrichment read it, just before its transaction starts.
  const racing: Db = {
    query: (sql, params) => db.query(sql, params),
    tx: async (fn) => {
      await db.query('UPDATE schedules SET content = $1 WHERE user_id = $2', [replaced, USER]);
      return db.tx(fn);
    },
  };
  await assert.rejects(enrichForUser(racing, { userId: USER, person: personOf('owner'), equipmentLabels: labels, bank }), /the schedule changed while it was being enriched/);
  assert.deepEqual(await snapshot(db), before, 'blocks and block_exercises unchanged');
  assert.equal(String((await db.query('SELECT content FROM schedules WHERE user_id = $1', [USER])).rows[0]?.content), replaced, 'the content is the replaced one');
});

test('inserting the legacy block archives every other active block of the person, in the same write', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seed(db);
  const stale = await db.query(
    "INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source) VALUES ($1, 26, 'volume', '2026-10-01', '2026-10-28', 'active', 'coach') RETURNING id::int AS id",
    [USER],
  );
  const outcome = await run(db);
  assert.equal(outcome.status, 'enriched');
  const active = (await db.query("SELECT id::int AS id, number FROM blocks WHERE user_id = $1 AND status = 'active'", [USER])).rows;
  assert.deepEqual(active, [{ id: outcome.status === 'enriched' ? outcome.blockId : -1, number: 27 }], 'only the new block is active');
  assert.equal((await db.query('SELECT status FROM blocks WHERE id = $1', [stale.rows[0]?.id])).rows[0]?.status, 'archived');
});

test('a schedule whose day and slot indexes are stored on only some exercises is refused with nothing written', async () => {
  const { db, close } = await makeDb();
  after(close);
  const legacy = legacySchedule();
  const first = must(legacy.days[1]?.exercises[0], 'day 2 first');
  first.day_index = 0;
  first.slot_index = 0;
  const raw = await seed(db, legacy);
  const before = await snapshot(db);
  const outcome = await run(db);
  assert.equal(outcome.status, 'refused');
  assert.match(outcome.status === 'refused' ? outcome.reason : '', /only some exercises/);
  assert.deepEqual(await snapshot(db), before);
  assert.equal(String((await db.query('SELECT content FROM schedules')).rows[0]?.content), raw);
});

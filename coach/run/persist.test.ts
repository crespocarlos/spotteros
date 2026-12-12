import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { loadBank } from '../bank.ts';
import { must, PROFILES, runPipeline } from '../fixtures.ts';
import { makeDb } from '../test-db.ts';
import type { Db, Queryable } from '../types.ts';
import { saveBlock } from './persist.ts';
import { loadEquipmentLabels, planToSchedule } from './schedule.ts';

const USER = '00000000-0000-4000-8000-0000000000aa';
const OTHER = '00000000-0000-4000-8000-0000000000bb';
const closers: (() => Promise<void>)[] = [];
after(async () => {
  await Promise.all(closers.map((c) => c()));
});

const run = runPipeline({ profile: must(PROFILES.a, 'fixture profile a'), blockNumber: 5, phase: 'intensity' });
const plan = { ...run.result.plan, briefs: Object.fromEntries(run.skeleton.days.map((d) => [d.index, 'brief'])), note: 'note' };
const schedule = planToSchedule({ skeleton: run.skeleton, plan, bank: loadBank(), equipmentLabels: loadEquipmentLabels(), fromDate: '2026-12-01', language: 'en' });
const audit = { model: 'm-1', promptVersion: 'coach-x', inputHash: 'h'.repeat(64) };
const slotCount = run.skeleton.days.reduce((n, d) => n + d.slots.length, 0);
/** When the seeded people asked for a new block. */
const ASKED_AT = '2026-11-20 10:00:00';

async function seed() {
  const { db, close } = await makeDb();
  closers.push(close);
  for (const [name, id] of [
    ['a', USER],
    ['b', OTHER],
  ] as const) {
    await db.query("INSERT INTO allowed_users (name, email, user_id) VALUES ('T', $1, $2)", [`${name}@example.com`, id]);
    await db.query('INSERT INTO preferences (user_id, onboarding_complete, resubmit_count) VALUES ($1, 1, 3)', [id]);
  }
  // an old live block, schedule, history and two pending notes (plus one of another person)
  await db.query("INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source) VALUES ($1, 4, 'volume', '2026-11-01', '2026-11-28', 'active', 'coach')", [USER]);
  await db.query("INSERT INTO schedules (user_id, content, from_date, to_date) VALUES ($1, '{\"title\":\"Workout 4\"}', '2026-11-01', '2026-11-28')", [USER]);
  await db.query('INSERT INTO schedule_history (user_id, content) VALUES ($1, \'{"title":"Workout 4"}\')', [USER]);
  await db.query("INSERT INTO session_notes (user_id, text) VALUES ($1, 'one'), ($1, 'two'), ($2, 'theirs')", [USER, OTHER]);
  // both asked for a new block
  await db.query("UPDATE preferences SET block_request_at = $2, block_request_reason = CASE WHEN user_id = $1 THEN 'too_hard' ELSE 'other' END", [USER, ASKED_AT]);
  return db;
}

/** Everything a save may touch, as one comparable string. */
const snapshot = async (db: Db) =>
  JSON.stringify(
    await Promise.all(
      [
        'SELECT user_id, number, status, to_date FROM blocks ORDER BY id',
        'SELECT COUNT(*) AS n FROM block_exercises',
        'SELECT user_id, content, from_date, to_date FROM schedules ORDER BY user_id',
        'SELECT user_id, content FROM schedule_history ORDER BY id',
        'SELECT id, consumed_at FROM session_notes ORDER BY id',
        'SELECT user_id, resubmit_count, block_request_at, block_request_reason FROM preferences ORDER BY user_id',
        'SELECT number, requested_at, request_reason FROM blocks ORDER BY id',
      ].map(async (sql) => (await db.query(sql)).rows),
    ),
  );

test('a save archives the old block and writes the new one everywhere, in one go', async () => {
  const db = await seed();
  const n = await saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule, result: audit, requestAt: ASKED_AT });
  assert.equal(n, 5);

  const blocks = (await db.query('SELECT number, status, source, phase, from_date, to_date, coach_note, model, prompt_version, input_hash FROM blocks WHERE user_id = $1 ORDER BY number', [USER]))
    .rows;
  assert.deepEqual(blocks[0], {
    number: 4,
    status: 'archived',
    source: 'coach',
    phase: 'volume',
    from_date: '2026-11-01',
    to_date: '2026-11-28',
    coach_note: null,
    model: null,
    prompt_version: null,
    input_hash: null,
  });
  assert.deepEqual(blocks[1], {
    number: 5,
    status: 'active',
    source: 'coach',
    phase: 'intensity',
    from_date: '2026-12-01',
    to_date: '2026-12-28',
    coach_note: 'note',
    model: 'm-1',
    prompt_version: 'coach-x',
    input_hash: 'h'.repeat(64),
  });

  const rows = (
    await db.query(
      'SELECT be.day_index, be.slot_index, be.exercise_id, be.role, be.pattern, be.sets, be.rep_min, be.rep_max, be.rest_s FROM block_exercises be JOIN blocks b ON b.id = be.block_id WHERE b.user_id = $1 AND b.number = 5',
      [USER],
    )
  ).rows;
  assert.equal(rows.length, slotCount);
  const first = must(must(run.skeleton.days[0], 'skeleton day 0').slots[0], 'slot 0 of day 0');
  const row = rows.find((r) => r.day_index === 0 && r.slot_index === first.slot);
  assert.ok(row, 'a saved row for the first slot');
  assert.equal(
    row.exercise_id,
    must(
      plan.slots.find((p) => p.day === 0 && p.slot === first.slot),
      'a planned slot for the first slot',
    ).exerciseId,
  );
  assert.deepEqual([row.role, row.pattern, row.sets, row.rep_min, row.rep_max, row.rest_s], [first.role, first.pattern, first.sets, first.repMin, first.repMax, first.restSeconds]);

  const live = (await db.query('SELECT content, from_date, to_date FROM schedules WHERE user_id = $1', [USER])).rows;
  assert.equal(live.length, 1);
  const blockId = Number(must((await db.query('SELECT id::int AS id FROM blocks WHERE user_id = $1 AND number = 5', [USER])).rows[0], 'the block row').id);
  const stored = { ...schedule, block_id: blockId };
  assert.deepEqual(JSON.parse(String(must(live[0], 'the live schedule row').content)), stored, 'the stored schedule carries the id of the block row');
  assert.deepEqual([must(live[0], 'the live schedule row').from_date, must(live[0], 'the live schedule row').to_date], ['2026-12-01', '2026-12-28']);

  const history = (await db.query('SELECT content FROM schedule_history WHERE user_id = $1 ORDER BY id', [USER])).rows;
  assert.equal(history.length, 2, 'the old row stays');
  assert.deepEqual(JSON.parse(String(must(history[1], 'the second history row').content)), stored);

  const notes = (await db.query('SELECT user_id, consumed_at FROM session_notes ORDER BY id')).rows;
  assert.ok(must(notes[0], 'note 0').consumed_at && must(notes[1], 'note 1').consumed_at);
  assert.equal(must(notes[2], 'note 2').consumed_at, null, "another person's note is untouched");
  const prefs = (await db.query('SELECT user_id, resubmit_count, block_request_at, block_request_reason FROM preferences ORDER BY user_id')).rows;
  assert.deepEqual(
    prefs.map((p) => [p.resubmit_count, p.block_request_at, p.block_request_reason]),
    [
      [0, null, null],
      [3, '2026-11-20 10:00:00', 'other'],
    ],
    "the request is fulfilled; another person's stays open",
  );
  const fulfilled = (await db.query('SELECT number, requested_at, request_reason FROM blocks WHERE user_id = $1 ORDER BY number', [USER])).rows;
  assert.deepEqual(fulfilled, [
    { number: 4, requested_at: null, request_reason: null },
    { number: 5, requested_at: '2026-11-20 10:00:00', request_reason: 'too_hard' },
  ]);
});

test('a request made after the run read the profile stays open for the next run, and the block does not record it', async () => {
  for (const [read, why] of [
    [ASKED_AT, 'the request read was fulfilled, then the person asked again'],
    [null, 'the run read no request; the person asked while it planned'],
  ] as const) {
    const db = await seed();
    await db.query("UPDATE preferences SET block_request_at = '2026-11-21 08:00:00', block_request_reason = 'too_easy' WHERE user_id = $1", [USER]);
    await saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule, result: audit, requestAt: read });
    const pref = (await db.query('SELECT resubmit_count, block_request_at, block_request_reason FROM preferences WHERE user_id = $1', [USER])).rows[0];
    assert.deepEqual(pref, { resubmit_count: 0, block_request_at: '2026-11-21 08:00:00', block_request_reason: 'too_easy' }, why);
    const block = (await db.query("SELECT requested_at, request_reason FROM blocks WHERE user_id = $1 AND status = 'active'", [USER])).rows[0];
    assert.deepEqual(block, { requested_at: null, request_reason: null }, why);
  }
});

test('noteIds limits which notes are consumed', async () => {
  const db = await seed();
  const ids = (await db.query('SELECT id::int AS id FROM session_notes WHERE user_id = $1 ORDER BY id', [USER])).rows.map((r) => Number(r.id));
  await saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule, result: audit, noteIds: [must(ids[0], 'the first note id')] });
  const notes = (await db.query('SELECT consumed_at FROM session_notes WHERE user_id = $1 ORDER BY id', [USER])).rows;
  assert.ok(must(notes[0], 'note 0').consumed_at);
  assert.equal(must(notes[1], 'note 1').consumed_at, null);
});

test('a first block works with no schedule, no active block and no pending notes', async () => {
  const { db, close } = await makeDb();
  closers.push(close);
  await db.query("INSERT INTO allowed_users (name, email, user_id) VALUES ('T', 'a@example.com', $1)", [USER]);
  assert.equal(await saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule, result: { model: null, promptVersion: null, inputHash: null } }), 5);
  assert.equal(Number(must((await db.query('SELECT COUNT(*) AS n FROM schedules')).rows[0], 'the count row').n), 1);
});

test('a failure on the last statement changes nothing', async () => {
  const db = await seed();
  const before = await snapshot(db);
  const failing: Db = {
    query: (sql, params) => db.query(sql, params),
    tx: (fn) =>
      db.tx((c: Queryable) =>
        fn({
          query: (sql, params) => {
            if (/resubmit_count/.test(sql)) throw new Error('forced failure on the last statement');
            return c.query(sql, params);
          },
        }),
      ),
  };
  await assert.rejects(saveBlock(failing, { userId: USER, skeleton: run.skeleton, plan, schedule, result: audit, requestAt: ASKED_AT }), /forced failure/);
  assert.equal(await snapshot(db), before, 'no new block, old schedule, notes and the open request untouched');
});

test('a second save of the same number fails cleanly and changes nothing', async () => {
  const db = await seed();
  await saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule, result: audit });
  const before = await snapshot(db);
  await assert.rejects(saveBlock(db, { userId: USER, skeleton: run.skeleton, plan, schedule: { ...schedule, title: 'again' }, result: audit }), /unique|duplicate/i);
  assert.equal(await snapshot(db), before);
  const active = await db.query("SELECT number FROM blocks WHERE user_id = $1 AND status = 'active'", [USER]);
  assert.deepEqual(
    active.rows.map((r) => r.number),
    [5],
    'the live block is still active, not archived by the failed save',
  );
});

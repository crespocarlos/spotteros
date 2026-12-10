import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { must } from '../fixtures.ts';
import { makeDb } from '../test-db.ts';
import { exerciseLedger, loadBlockHistory } from './ledger.ts';
import { existingBlockNumbers, insertBackfill, missingNumbers, parseLegacyBlocks, parsePrescription, parseRestSeconds, planBackfill, resolveExerciseId } from './legacy.ts';

const U1 = '00000000-0000-4000-8000-000000000001';

const bank = loadBank();
const fixture = readFileSync(new URL('../fixtures/legacy/past_workouts.md', import.meta.url), 'utf8');

test('parseLegacyBlocks reads blocks, dates, days and exercise fields', () => {
  const blocks = parseLegacyBlocks(fixture);
  assert.deepEqual(
    blocks.map((b) => b.number),
    [19, 21, 21, 22],
  );
  const b21 = blocks[1];
  assert.equal(b21?.fromDate, '2026-05-01');
  assert.ok(b21 && b21.toDate.length === 10);
  const first = b21?.days[0]?.exercises[0];
  assert.ok(first && first.name.length > 0 && first.prescription.includes('/'));
  assert.ok(first?.rest.endsWith('s'));
  assert.ok(first?.machine);
  assert.ok(first?.cues);
  assert.deepEqual(first?.muscleGroups, []);
  assert.match(b21?.days[0]?.title ?? '', /Upper Body/);
});

test('coach_brief lines are read and ignored', () => {
  const md = '## Workout 5\nFrom: 2026-01-01\nTo: 2026-01-28\n### 1 - A\ncoach_brief: - looks like - a dash: but is not an exercise\n - Push-ups: 3 / 10\n   rest: 60s\n';
  const [block] = parseLegacyBlocks(md);
  assert.deepEqual(
    block?.days[0]?.exercises.map((e) => e.name),
    ['Push-ups'],
  );
});

test('muscle_groups, youtube and the other indented fields are read', () => {
  const md =
    '## Workout 9\nFrom: 2026-01-01\nTo: 2026-01-28\n### 1 - A\n - Push-ups: 3 / 10\n   rest: 60s\n   machine: Mat\n   cues: Brace.\n   youtube: https://youtu.be/x\n   muscle_groups: [Chest, Triceps, Shoulders]\n';
  const ex = parseLegacyBlocks(md)[0]?.days[0]?.exercises[0];
  assert.deepEqual(ex, { name: 'Push-ups', prescription: '3 / 10', rest: '60s', machine: 'Mat', cues: 'Brace.', youtubeUrl: 'https://youtu.be/x', muscleGroups: ['Chest', 'Triceps', 'Shoulders'] });
});

test('text before the first workout heading is ignored', () => {
  assert.deepEqual(parseLegacyBlocks('# Past workouts\n\nnotes\n'), []);
});

test('parsePrescription', () => {
  assert.deepEqual(parsePrescription('4 / 6 to 8'), { sets: 4, repMin: 6, repMax: 8 });
  assert.deepEqual(parsePrescription('3 / 12'), { sets: 3, repMin: 12, repMax: 12 });
  assert.deepEqual(parsePrescription('2 + D / 8'), { sets: 2, repMin: 8, repMax: 8 });
  assert.deepEqual(parsePrescription('3 / máximo'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('4 / max'), { sets: 4, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('3 / 10 back and forth'), { sets: 3, repMin: 10, repMax: 10 });
  assert.deepEqual(parsePrescription('3 / 20 seconds each side'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('3 / 30s'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('whatever'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('5'), { sets: 5, repMin: null, repMax: null });
});

test('parseRestSeconds', () => {
  assert.equal(parseRestSeconds('90s'), 90);
  assert.equal(parseRestSeconds('2 min'), 120);
  assert.equal(parseRestSeconds(''), null);
});

test('resolveExerciseId matches names and aliases ignoring case and punctuation', () => {
  assert.equal(resolveExerciseId(bank, 'Smith Machine Squat'), 'smith-machine-squat');
  assert.equal(resolveExerciseId(bank, 'smith machine  squat'), 'smith-machine-squat');
  assert.ok(resolveExerciseId(bank, 'Push-ups'));
  assert.equal(resolveExerciseId(bank, 'Definitely Not An Exercise'), null);
});

test('planBackfill keeps the newer duplicate, reports unresolved names and parses prescriptions', () => {
  const blocks = parseLegacyBlocks(fixture);
  const plan = planBackfill({ blocks, bank, existingNumbers: [] });
  assert.deepEqual(
    plan.inserts.map((b) => b.number),
    [19, 21, 22],
  );
  assert.equal(plan.inserts[1]?.fromDate, '2026-05-01');
  assert.equal(plan.skipped.length, 1);
  assert.equal(plan.skipped[0]?.number, 21);
  assert.match(plan.skipped[0]?.reason ?? '', /duplicate/);
  assert.deepEqual(plan.unresolved, []);
  const b22 = plan.inserts[2];
  assert.deepEqual(
    b22?.exercises.map((e) => [e.sets, e.repMin, e.repMax, e.restSeconds]),
    [
      [3, null, null, 60],
      [2, 8, 8, 120],
      [3, null, null, 30],
    ],
  );
  const e = b22?.exercises[1];
  assert.equal(e?.exerciseId, 'smith-machine-squat');
  assert.equal(e?.pattern, 'squat');
  assert.equal(e?.role, bank.find((x) => x.id === 'smith-machine-squat')?.roles[0]);
});

test('planBackfill reports unresolved names and skips blocks that already exist', () => {
  const md =
    '## Workout 1\nFrom: 2026-01-01\nTo: 2026-01-28\n### 1 - A\n - Mystery Machine: 3 / 10\n   rest: 60s\n - Push-ups: 3 / 10\n   rest: 60s\n\n## Workout 2\nFrom: 2026-02-01\nTo: 2026-02-28\n### 1 - A\n - Push-ups: 3 / 10\n';
  const plan = planBackfill({ blocks: parseLegacyBlocks(md), bank, existingNumbers: [2] });
  assert.deepEqual(plan.unresolved, [{ block: 1, name: 'Mystery Machine' }]);
  assert.equal(plan.inserts.length, 1);
  assert.equal(plan.inserts[0]?.exercises.length, 1);
  assert.deepEqual(plan.skipped, [{ number: 2, reason: 'already imported' }]);
});

test('duplicate with equal From dates keeps the earlier block in input order', () => {
  const md = '## Workout 3\nFrom: 2026-01-01\n### 1 - A\n - Push-ups: 3 / 10\n\n## Workout 3\nFrom: 2026-01-01\n### 1 - A\n - Smith Machine Squat: 3 / 10\n';
  const plan = planBackfill({ blocks: parseLegacyBlocks(md), bank, existingNumbers: [] });
  assert.equal(plan.inserts[0]?.exercises[0]?.exerciseId, resolveExerciseId(bank, 'Push-ups'));
});

test('missingNumbers lists the gaps', () => {
  assert.deepEqual(missingNumbers([1, 2, 4, 7]), [3, 5, 6]);
  assert.deepEqual(missingNumbers([]), []);
});

test('backfill into a scratch database is idempotent and lands in the ledger', async () => {
  const { db } = await makeDb();
  const plan = planBackfill({ blocks: parseLegacyBlocks(fixture), bank, existingNumbers: await existingBlockNumbers(db, U1) });
  await insertBackfill(db, U1, plan.inserts, '2026-11-25T00:00:00Z');
  const first = await db.query('SELECT COUNT(*) AS count FROM blocks');
  assert.equal(Number(first.rows[0]?.count), 3);

  const again = planBackfill({ blocks: parseLegacyBlocks(fixture), bank, existingNumbers: await existingBlockNumbers(db, U1) });
  assert.equal(again.inserts.length, 0);
  await insertBackfill(db, U1, again.inserts, 'later');
  assert.equal(Number((await db.query('SELECT COUNT(*) AS count FROM blocks')).rows[0]?.count), 3);

  const history = await loadBlockHistory(db, U1);
  assert.deepEqual(
    history.map((b) => [b.number, b.source, b.phase, b.exercises.length > 0]),
    [
      [22, 'legacy', 'volume', true],
      [21, 'legacy', 'volume', true],
      [19, 'legacy', 'volume', true],
    ],
  );
  assert.ok(exerciseLedger(history)['smith-machine-squat']);
});

test('an empty block left by a crash is removed and redone', async () => {
  const { db } = await makeDb();
  await db.query("INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, 22, 'volume', 'a', 'b', 'archived', 'legacy', 'now')", [U1]);
  assert.deepEqual(await existingBlockNumbers(db, U1), []);
  const plan = planBackfill({ blocks: parseLegacyBlocks(fixture), bank, existingNumbers: [] });
  await insertBackfill(db, U1, plan.inserts, 'now');
  assert.equal(Number((await db.query('SELECT COUNT(*) AS count FROM blocks WHERE number = 22')).rows[0]?.count), 1);
});

test('existingBlockNumbers only reads: an empty block is left alone', async () => {
  const { db } = await makeDb();
  await db.query("INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, 5, 'volume', 'a', 'b', 'archived', 'legacy', 'now')", [U1]);
  assert.deepEqual(await existingBlockNumbers(db, U1), []);
  assert.equal(Number((await db.query('SELECT COUNT(*) AS count FROM blocks')).rows[0]?.count), 1);
});

test('a failure while inserting a block rolls back the whole block and keeps earlier ones', async () => {
  const { db } = await makeDb();
  const plan = planBackfill({ blocks: parseLegacyBlocks(fixture), bank, existingNumbers: [] });
  const [first, second] = plan.inserts;
  assert.ok(first && second);
  const broken = { ...second, exercises: [...second.exercises, { ...must(second.exercises[0], 'the first exercise') }] }; // repeats a slot
  await assert.rejects(insertBackfill(db, U1, [first, broken], 'now'), /duplicate key|unique/i);
  assert.deepEqual(
    (await db.query('SELECT number FROM blocks')).rows.map((r) => Number(r.number)),
    [first.number],
  );
  assert.equal(Number((await db.query(`SELECT COUNT(*) AS count FROM block_exercises WHERE block_id NOT IN (SELECT id FROM blocks)`)).rows[0]?.count), 0);
});

test('a block with no resolvable exercises is skipped and reported, not inserted empty', () => {
  const md = '## Workout 4\nFrom: 2026-01-01\nTo: 2026-01-28\n### 1 - A\n - Mystery Machine: 3 / 10\n\n## Workout 5\nFrom: 2026-02-01\nTo: 2026-02-28\n';
  const plan = planBackfill({ blocks: parseLegacyBlocks(md), bank, existingNumbers: [] });
  assert.deepEqual(plan.inserts, []);
  assert.deepEqual(
    plan.skipped.map((s) => [s.number, s.reason]),
    [
      [4, 'no resolvable exercises'],
      [5, 'no resolvable exercises'],
    ],
  );
  assert.deepEqual(plan.unresolved, [{ block: 4, name: 'Mystery Machine' }]);
});

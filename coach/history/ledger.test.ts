import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HISTORY_BLOCKS } from '../config.ts';
import { must } from '../fixtures.ts';
import { makeDb } from '../test-db.ts';
import type { BlockRecord, Db } from '../types.ts';
import { exerciseLedger, lastBlockSlots, loadBlockHistory, phaseHistory } from './ledger.ts';

const U1 = '00000000-0000-4000-8000-000000000001';
const U2 = '00000000-0000-4000-8000-000000000002';

async function seed(db: Db, user: string, number: number, exercises: [string, number, number][], extra: { phase?: string; source?: string } = {}) {
  const r = await db.query('INSERT INTO blocks (user_id, number, phase, from_date, to_date, status, source, created_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id', [
    user,
    number,
    extra.phase ?? 'volume',
    '2026-01-01',
    '2026-01-28',
    'archived',
    extra.source ?? 'coach',
    'now',
  ]);
  for (const [exerciseId, day, slot] of exercises) {
    await db.query('INSERT INTO block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets, rep_min, rep_max, rest_s) VALUES ($1, $2, $3, $4, $5, $6, 3, 8, 10, 90)', [
      Number(r.rows[0]?.id),
      day,
      slot,
      exerciseId,
      `role-${exerciseId}-${number}`,
      `pattern-${exerciseId}`,
    ]);
  }
}

test('loadBlockHistory defaults to HISTORY_BLOCKS blocks, newest first', async () => {
  assert.ok(HISTORY_BLOCKS >= 10);
  const { db } = await makeDb();
  for (let n = 1; n <= HISTORY_BLOCKS + 1; n++) await seed(db, U1, n, [['a', 0, 0]]);
  const h = await loadBlockHistory(db, U1);
  assert.equal(h.length, HISTORY_BLOCKS);
  assert.equal(h[0]?.number, HISTORY_BLOCKS + 1);
  assert.equal(h.at(-1)?.number, 2);
});

test('loadBlockHistory returns the newest blocks first, ordered by day and slot, isolated per user', async () => {
  const { db } = await makeDb();
  await seed(db, U1, 1, [['a', 0, 0]]);
  await seed(
    db,
    U1,
    2,
    [
      ['b', 1, 0],
      ['a', 0, 1],
      ['c', 0, 0],
    ],
    { phase: 'intensity' },
  );
  await seed(db, U1, 3, [['a', 0, 0]], { phase: 'variation', source: 'legacy' });
  await seed(db, U2, 9, [['zzz', 0, 0]]);

  const h = await loadBlockHistory(db, U1, { blocks: 2 });
  assert.deepEqual(
    h.map((b) => b.number),
    [3, 2],
  );
  assert.deepEqual(
    h[1]?.exercises.map((e) => `${e.dayIndex}:${e.slotIndex}:${e.exerciseId}`),
    ['0:0:c', '0:1:a', '1:0:b'],
  );
  assert.equal(h[0]?.source, 'legacy');
  assert.deepEqual(h[1]?.exercises[0], {
    dayIndex: 0,
    slotIndex: 0,
    exerciseId: 'c',
    role: 'role-c-2',
    pattern: 'pattern-c',
    sets: 3,
    repMin: 8,
    repMax: 10,
    restSeconds: 90,
  });
  assert.ok(h.every((b) => b.exercises.every((e) => e.exerciseId !== 'zzz')));
  assert.equal((await loadBlockHistory(db, U1)).length, 3);
});

test('fewer blocks than requested, and no blocks', async () => {
  const { db } = await makeDb();
  assert.deepEqual(await loadBlockHistory(db, '00000000-0000-4000-8000-0000000000ff', { blocks: 6 }), []);
  await seed(db, U1, 1, [['a', 0, 0]]);
  assert.equal((await loadBlockHistory(db, U1, { blocks: 6 })).length, 1);
});

function history(blocks: Record<number, string[]>, newestFirst: number[]): BlockRecord[] {
  return newestFirst.map((number) => ({
    id: number,
    number,
    phase: 'volume',
    source: 'coach',
    fromDate: '',
    toDate: '',
    exercises: (blocks[number] ?? []).map((exerciseId, i) => ({
      dayIndex: 0,
      slotIndex: i,
      exerciseId,
      role: 'accessory',
      pattern: 'p',
      sets: 3,
      repMin: 8,
      repMax: 10,
      restSeconds: 60,
    })),
  }));
}

test('ledger: streak counts back from the newest block', () => {
  const h = history({ 1: ['gap'], 2: ['gap'], 3: ['gap'], 4: [], 5: ['stable', 'once'], 6: ['stable'], 7: ['stable'], 8: ['stable'] }, [8, 7, 6, 5, 4, 3, 2, 1]);
  const ledger = exerciseLedger(h);
  assert.equal(ledger.stable?.consecutive, 4);
  assert.deepEqual(ledger.stable?.blocksUsed, [8, 7, 6, 5]);
  assert.equal(ledger.once?.consecutive, 0);
  assert.equal(ledger.once?.lastBlock, 5);
  assert.equal(ledger.gap?.consecutive, 0);
  assert.deepEqual(ledger.gap?.blocksUsed, [3, 2, 1]);
});

test('ledger: an exercise used in blocks 1 to 3 and 5 has streak 0 when block 6 is newest', () => {
  const ledger = exerciseLedger(history({ 1: ['x'], 2: ['x'], 3: ['x'], 4: [], 5: ['x'], 6: [] }, [6, 5, 4, 3, 2, 1]));
  assert.equal(ledger.x?.consecutive, 0);
  assert.equal(exerciseLedger(history({ 1: ['x'], 2: ['x'], 3: ['x'], 4: [], 5: ['x'] }, [5, 4, 3, 2, 1])).x?.consecutive, 1);
});

test('ledger: last role and pattern come from the newest block that used the exercise', async () => {
  const { db } = await makeDb();
  await seed(db, U1, 1, [['a', 0, 0]]);
  await seed(db, U1, 2, [['a', 0, 0]]);
  const ledger = exerciseLedger(await loadBlockHistory(db, U1));
  assert.equal(ledger.a?.lastRole, 'role-a-2');
  assert.equal(ledger.a?.lastBlock, 2);
  assert.equal(ledger.a?.consecutive, 2);
});

test('ledger: an exercise listed twice in one block counts once', () => {
  const ledger = exerciseLedger(history({ 1: ['a', 'a'] }, [1]));
  assert.deepEqual(ledger.a?.blocksUsed, [1]);
});

test('empty history gives an empty ledger', () => {
  assert.deepEqual(exerciseLedger([]), {});
  assert.deepEqual(lastBlockSlots([]), {});
  assert.deepEqual(phaseHistory([]), []);
});

test('lastBlockSlots uses the newest coach block and skips legacy ones', () => {
  const h = history({ 1: ['old'], 2: ['mid', 'mid2'], 3: ['legacy'] }, [3, 2, 1]);
  must(h[0], 'newest block').source = 'legacy';
  assert.deepEqual(lastBlockSlots(h), { '0:0': 'mid', '0:1': 'mid2' });
  const allLegacy = h.map((b) => ({ ...b, source: 'legacy' as const }));
  assert.deepEqual(lastBlockSlots(allLegacy), {});
});

test('swaps: a block is read as planned at its end, and the ledger counts every exercise the block planned', async () => {
  const { db } = await makeDb();
  await seed(db, U1, 1, [
    ['squat', 0, 0],
    ['row', 0, 1],
    ['curl', 1, 0],
  ]);
  await seed(db, U1, 2, [
    ['squat', 0, 0],
    ['row', 0, 1],
    ['curl', 1, 0],
  ]);
  const id = async (n: number) => Number((await db.query('SELECT id FROM blocks WHERE user_id = $1 AND number = $2', [U1, n])).rows[0]?.id);
  const swap = (block: number, day: number, slot: number, from: string, to: string, created: string, ended: string | null = null) =>
    db.query('INSERT INTO schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id, created_at, ended_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)', [
      U1,
      block,
      day,
      slot,
      from,
      to,
      created,
      ended,
    ]);
  const b2 = await id(2);
  // Block 2: squat swapped to goblet (still open at the end); row swapped to pulldown, then that swap undone; curl swapped twice.
  await swap(b2, 0, 0, 'squat', 'goblet', '2026-01-10T08:00:00.000Z');
  await swap(b2, 0, 1, 'row', 'pulldown', '2026-01-11T08:00:00.000Z', '2026-01-11T08:01:00.000Z');
  await swap(b2, 1, 0, 'curl', 'hammer', '2026-01-12T08:00:00.000Z', '2026-01-20T08:00:00.000Z');
  await swap(b2, 1, 0, 'curl', 'cable-curl', '2026-01-20T08:00:00.000Z');
  // Another person's swap of the same block id changes nothing here.
  await db.query("INSERT INTO schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) VALUES ($1, $2, 0, 1, 'row', 'other')", [U2, b2]);

  const h = await loadBlockHistory(db, U1);
  const [newest, older] = h;
  assert.deepEqual(
    must(newest, 'block 2').exercises.map((e) => [e.dayIndex, e.slotIndex, e.exerciseId, e.role]),
    [
      [0, 0, 'goblet', 'role-squat-2'],
      [0, 1, 'row', 'role-row-2'],
      [1, 0, 'cable-curl', 'role-curl-2'],
    ],
    'the slots as planned at the end; the undone swap leaves row in place',
  );
  assert.deepEqual(
    must(newest, 'block 2')
      .alsoPlanned?.map((e) => e.exerciseId)
      .sort(),
    ['curl', 'hammer', 'pulldown', 'squat'],
  );
  assert.equal(must(older, 'block 1').alsoPlanned, undefined, 'a block without swaps is unchanged');

  assert.deepEqual(lastBlockSlots(h), { '0:0': 'goblet', '0:1': 'row', '1:0': 'cable-curl' }, 'anchors use the plan at the end');
  const ledger = exerciseLedger(h);
  assert.deepEqual(ledger.squat?.blocksUsed, [2, 1], 'the swapped-away exercise was planned in block 2 too');
  assert.equal(ledger.squat?.consecutive, 2);
  assert.deepEqual(ledger.goblet?.blocksUsed, [2]);
  assert.deepEqual(ledger.hammer?.blocksUsed, [2]);
  assert.equal(ledger.other, undefined);
});

test('phaseHistory lists phases newest first', () => {
  const h = history({ 1: [], 2: [], 3: [] }, [3, 2, 1]);
  must(h[0], 'newest block').phase = 'variation';
  must(h[1], 'second block').phase = 'intensity';
  assert.deepEqual(phaseHistory(h), ['variation', 'intensity', 'volume']);
});

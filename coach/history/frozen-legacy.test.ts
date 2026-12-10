import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { makeDb } from '../test-db.ts';
import { exerciseLedger, loadBlockHistory } from './ledger.ts';
import { insertBackfill, missingNumbers, parseLegacyBlocks, planBackfill } from './legacy.ts';

const U1 = '00000000-0000-4000-8000-000000000001';

// The 11 exercises that every one of the last 14 blocks of the synthetic fixture uses.
const REPEATED = [
  'smith-machine-squat',
  'wide-grip-articulated-pulldown',
  'unilateral-leg-curl',
  'unilateral-leg-extension',
  'machine-shoulder-press-neutral',
  'back-extension',
  'ab-wheel-rollout-with-support',
  'lower-abs-with-legs-extended',
  'jackknife-sit-up',
  'rowing-sit-up',
  'stability-ball-plank-rocking',
];

function plan(dir: URL) {
  const read = (f: string) => readFileSync(new URL(f, dir), 'utf8');
  const blocks = [...parseLegacyBlocks(read('current_schedule.md')), ...parseLegacyBlocks(read('past_workouts.md'))];
  return { blocks, plan: planBackfill({ blocks, bank: loadBank(), existingNumbers: [] }) };
}

// A synthetic legacy history: 25 blocks (numbers 1 to 27 without 7 and 13, 21 twice), made-up dates, bank names.
test('the synthetic legacy history shows the 11 repeated exercises with streaks of 10 or more', async () => {
  const frozen = new URL('../fixtures/legacy/frozen/', import.meta.url);
  const { blocks, plan: p } = plan(frozen);
  assert.deepEqual(p.unresolved, []);
  assert.equal(p.inserts.length, 25);
  assert.deepEqual(missingNumbers(blocks.map((b) => b.number)), [7, 13]);
  assert.deepEqual(
    p.skipped.map((s) => s.number),
    [21],
  );
  assert.equal(p.inserts.find((b) => b.number === 21)?.fromDate, '2021-09-20');

  const { db } = await makeDb();
  await insertBackfill(db, U1, p.inserts, 'now');
  const ledger = exerciseLedger(await loadBlockHistory(db, U1));
  for (const id of REPEATED) assert.ok((ledger[id]?.consecutive ?? 0) >= 10, `${id}: ${ledger[id]?.consecutive}`);
});

process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { runBatch } from '../run/batch.ts';
import { buildForUser } from '../run/run.ts';
import { makeDb } from '../test-db.ts';
import { personIdOf, seedPerson } from '../test-seed.ts';

// What the person does after a block (exclusions, how hard the workouts felt) is read from the database and
// changes the next block, the same way ratings do (ratings.test.ts).

const USER = '00000000-0000-4000-8000-0000000000e8';

test('an excluded exercise never returns, and two hard workouts in a row ask for an earlier deload', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seedPerson(db, { name: 'ana', userId: USER, legacy: false });
  await runBatch(db, { allExpired: false, personId: personIdOf('ana'), fallbackOnly: true, model: 'm', dryRun: false, today: '2026-12-01' });
  const build = () => buildForUser(db, { personId: personIdOf('ana'), fallbackOnly: true, model: 'm' });
  const before = await build();
  assert.equal(before.adjustments.earlyDeload, undefined, 'a healthy history asks for nothing');

  // Two hard workouts first; this rebuild is the control for the exclusion below (same sessions, no exclusion).
  const day = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
  for (const n of [3, 1]) {
    await db.query('INSERT INTO sessions (workout, day, duration_seconds, logged_at, effort, user_id) VALUES ($1, $2, $3, $4, $5, $6)', ['Workout 1', 'Day 1', 3000, day(n), 5, USER]);
  }
  const control = await build();
  assert.equal(control.adjustments.earlyDeload, true, 'two efforts of 5 in a row ask for an early deload');
  const chosen = control.plan.slots.find((s) => control.skeleton.days[s.day]?.slots.find((k) => k.slot === s.slot)?.role !== 'main');
  assert.ok(chosen, 'the control block has an accessory');

  await db.query('INSERT INTO exercise_exclusions (user_id, exercise_id, exercise_name, reason) VALUES ($1, $2, $3, $4)', [USER, chosen.exerciseId, 'An accessory', 'asked']);
  const excluded = await build();
  assert.ok(!excluded.plan.slots.some((s) => s.exerciseId === chosen.exerciseId), 'the excluded exercise is not in the next block');
});

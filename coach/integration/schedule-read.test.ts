process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { asUser } from '../../db/testing/auth-stub.ts';
import { runBatch } from '../run/batch.ts';
import { makeDb } from '../test-db.ts';
import { personIdOf, seedPerson } from '../test-seed.ts';

// The live app reads the saved block with supabase-js as the signed-in person, so the test reads it
// the same way: as the `authenticated` role with the person's id, under row-level security.

const USER = '00000000-0000-4000-8000-0000000000d1';
const OTHER = '00000000-0000-4000-8000-0000000000d2';

interface Schedule {
  title: string;
  from_date: string;
  to_date: string;
  days: { title: string; exercises: Record<string, unknown>[] }[];
}

test('each person reads only their own schedule through RLS, and the saved one has the shape the frontend types describe', async () => {
  const { db, close } = await makeDb();
  after(close);
  await seedPerson(db, { name: 'ana', userId: USER, schedule: { toDate: '2026-11-30' } });
  // Someone else is enrolled with a schedule of their own, so "sees only theirs" depends on the owner clause.
  await seedPerson(db, { name: 'bea', userId: OTHER, legacy: false, schedule: { toDate: '2999-01-01' } });
  const summary = await runBatch(db, { allExpired: false, personId: personIdOf('ana'), fallbackOnly: true, model: 'm', dryRun: false, today: '2026-12-01' });
  assert.equal(summary.saved.length, 1);

  const read = await asUser(db, USER, (c) => c.query('SELECT content FROM schedules'));
  assert.equal(read.rows.length, 1, 'the person sees exactly their own schedule');
  const schedule = JSON.parse(String(read.rows[0]?.content)) as Schedule;
  const other = await asUser(db, OTHER, (c) => c.query('SELECT content FROM schedules'));
  assert.equal(other.rows.length, 1, 'the other person sees exactly one schedule');
  assert.equal((JSON.parse(String(other.rows[0]?.content)) as Schedule).title, 'Workout 22', 'and it is their own, not the one the save wrote for the first person');
  assert.equal(schedule.title, 'Workout 23');
  assert.deepEqual([schedule.from_date, schedule.to_date], ['2026-12-01', '2026-12-28']);
  assert.ok(schedule.days.length >= 3);
  for (const day of schedule.days) {
    assert.equal(typeof day.title, 'string');
    for (const e of day.exercises) {
      assert.equal(typeof e.name, 'string');
      assert.match(String(e.prescription), /^\d+ \/ \d+( to \d+)?( seconds)?$/);
      assert.match(String(e.rest), /^\d+s$/);
    }
  }
});

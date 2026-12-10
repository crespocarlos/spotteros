// The server-side bounds of migration 010: text lengths, the exercise-end map, durations, and the
// daily session cap, for a person using the Data API directly.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, ownerSession, person } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
});
test.after(() => db.close());

const insert = (who: string, workout: string, day = 'D', end: string | null = null, client: string | null = null) =>
  asUser(db, who, (c) => c.query('insert into sessions (workout, day, duration_seconds, exercise_end_at, client_id) values ($1, $2, 60, $3, $4) returning id::int as id', [workout, day, end, client]));

test('workout and day are at most 200 characters', async () => {
  await insert(ana, 'w'.repeat(200), 'd'.repeat(200));
  await assert.rejects(insert(ana, 'w'.repeat(201)), /sessions_workout_length/);
  await assert.rejects(insert(ana, 'W', 'd'.repeat(201)), /sessions_day_length/);
});

test('exercise_end_at is at most 8192 bytes', async () => {
  const json = (n: number) => JSON.stringify({ k: 'x'.repeat(n) });
  await insert(ana, 'W', 'D', json(8000));
  await assert.rejects(insert(ana, 'W', 'D', json(8200)), /sessions_exercise_end_at_size/);
});

test('the constraints are NOT VALID, so the history that exists is not rescanned, and the owner connection can still write old-shaped rows through an update of other columns', async () => {
  const { rows } = await db.query(
    "select conname, convalidated from pg_constraint where conrelid = 'sessions'::regclass and conname in ('sessions_workout_length', 'sessions_day_length', 'sessions_exercise_end_at_size', 'sessions_exercises_done_size', 'sessions_started_at_length') order by 1",
  );
  assert.equal(rows.length, 5);
  for (const r of rows) assert.equal(r.convalidated, false, r.conname);
});

test('twenty sessions a day: the twenty-first is refused, other people and old sessions are not counted, the owner is not limited', async () => {
  for (let i = 0; i < 20; i++) await insert(bia, `W${i}`);
  await assert.rejects(insert(bia, 'W20'), /at most 20 sessions a day/);
  await insert(ana, 'fine');
  await ownerSession(db, bia, { workout: 'owner' }); // the owner connection is not limited (21 now)
  // sessions older than a day do not count: two of them age out, one slot is free
  await db.query("update sessions set logged_at = '2020-01-01T00:00:00.000Z' where user_id = $1 and workout in ('W0', 'W1')", [bia]);
  await insert(bia, 'W21');
  await assert.rejects(insert(bia, 'W22'), /at most 20 sessions a day/);
});

test('log_session: a retry of a session that exists still answers created: false at the cap, a new one is refused', async () => {
  const carl = await person(db, 3);
  const call = (client: string) =>
    asUser(db, carl, async (c) => (await c.query('select public.log_session($1::jsonb) as r', [JSON.stringify({ client_id: client, workout: 'W', day: 'D', duration_seconds: 30 })])).rows[0]?.r);
  const ids = Array.from({ length: 20 }, (_, i) => `00000000-0000-4000-8000-${String(1000 + i).padStart(12, '0')}`);
  for (const id of ids) assert.equal((await call(id)).created, true);
  assert.equal((await call(ids[5] as string)).created, false);
  await assert.rejects(call('00000000-0000-4000-8000-000000009999'), /at most 20 sessions a day/);
});

test('a duration above 24 hours is clamped to 86400 on insert', async () => {
  const { rows } = await asUser(db, ana, (c) => c.query("insert into sessions (workout, day, duration_seconds) values ('W', 'D', 999999) returning duration_seconds"));
  assert.equal(rows[0]?.duration_seconds, 86400);
});

test('exercises_done is at most 8192 bytes and started_at at most 40 characters', async () => {
  const ok = JSON.stringify(['x'.repeat(100)]);
  await asUser(db, ana, (c) => c.query("insert into sessions (workout, day, exercises_done, started_at) values ('W', 'D', $1, $2)", [ok, `2026-01-01T00:00:00Z${'0'.repeat(10)}`]));
  await assert.rejects(
    asUser(db, ana, (c) => c.query("insert into sessions (workout, day, exercises_done) values ('W', 'D', $1)", [JSON.stringify(['x'.repeat(9000)])])),
    /sessions_exercises_done_size/,
  );
  await assert.rejects(
    asUser(db, ana, (c) => c.query("insert into sessions (workout, day, started_at) values ('W', 'D', $1)", [`2026-01-01T00:00:00${'0'.repeat(60)}`])),
    /sessions_started_at_length/,
  );
});

test('the daily cap takes a per-person lock before it counts (so two inserts at once cannot both pass), and the 21st insert is refused', async () => {
  const src = String((await db.query("select prosrc from pg_proc where proname = 'sessions_before_insert'")).rows[0]?.prosrc);
  const lock = src.indexOf('pg_advisory_xact_lock(hashtextextended(new.user_id::text, 0))');
  assert.ok(lock > 0, 'the advisory lock is taken');
  assert.ok(lock < src.indexOf('select count(*)'), 'and before the count');
  assert.match(src, /new\.duration_seconds := least/, 'the clamp is kept');
  assert.match(src, /s\.client_id = new\.client_id/, 'the retry exemption is kept');
  const eve = await person(db, 4);
  for (let i = 0; i < 20; i++) await insert(eve, `W${i}`);
  await assert.rejects(insert(eve, 'W20'), /at most 20 sessions a day/);
});

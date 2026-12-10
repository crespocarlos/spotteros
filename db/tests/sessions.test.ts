// The session rules Postgres enforces for a person using the Data API:
// server-set time, clamped duration, required fields, a rating window.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { HOUR, iso, makeRlsDb, ownerSession, person, uid } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
});
test.after(() => db.close());

const insert = (user: string, row: Record<string, unknown>) =>
  asUser(db, user, (c) =>
    c.query(
      `insert into sessions (workout, day, duration_seconds, exercise_end_at ${row.user_id ? ', user_id' : ''})
       values ($1, $2, $3, $4 ${row.user_id ? ', $5' : ''}) returning id::int as id, user_id, logged_at, duration_seconds`,
      [row.workout, row.day, row.duration_seconds, row.exercise_end_at ?? null, ...(row.user_id ? [row.user_id] : [])],
    ),
  );

test('an insert gets its owner and its time from the server', async () => {
  const { rows } = await insert(ana, { workout: 'W1', day: 'D1', duration_seconds: 1800 });
  assert.equal(rows[0]?.user_id, ana, 'user_id defaults to the signed-in person');
  assert.ok(Math.abs(Date.parse(rows[0]?.logged_at) - Date.now()) < 60000);
  assert.match(rows[0]?.logged_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/, 'an ISO timestamp with milliseconds and a Z');
});

test('a client-supplied logged_at is overwritten by the server clock', async () => {
  const { rows } = await asUser(db, ana, (c) => c.query(`insert into sessions (workout, day, logged_at) values ('W', 'D', '2000-01-01T00:00:00.000Z') returning logged_at`));
  assert.notEqual(rows[0]?.logged_at, '2000-01-01T00:00:00.000Z');
  assert.ok(Date.parse(rows[0]?.logged_at) > Date.parse('2025-01-01'));
});

test('duration_seconds is clamped to 0 and a negative one becomes 0; anything above 24 hours is clamped to 86400; the integer limit is the other end', async () => {
  assert.equal((await insert(ana, { workout: 'W', day: 'D', duration_seconds: -50 })).rows[0]?.duration_seconds, 0);
  assert.equal((await insert(ana, { workout: 'W', day: 'D', duration_seconds: 2147483647 })).rows[0]?.duration_seconds, 86400);
  assert.equal((await insert(ana, { workout: 'W', day: 'D', duration_seconds: null })).rows[0]?.duration_seconds, 0);
  await assert.rejects(insert(ana, { workout: 'W', day: 'D', duration_seconds: 2147483648 }), /out of range/);
});

test('workout and day are required', async () => {
  for (const [workout, day] of [
    [null, 'D'],
    ['W', null],
    ['', 'D'],
    ['W', ''],
    ['  ', 'D'],
    ['W', ' '],
  ]) {
    await assert.rejects(insert(ana, { workout, day, duration_seconds: 10 }), /not-null|violates check/, JSON.stringify([workout, day]));
  }
});

test('exercise_end_at must be JSON text', async () => {
  const ok = await insert(ana, { workout: 'W', day: 'D', duration_seconds: 1, exercise_end_at: JSON.stringify({ Squat: '2026-11-01T10:00:00Z' }) });
  assert.equal(ok.rowCount, 1);
  await assert.rejects(insert(ana, { workout: 'W', day: 'D', duration_seconds: 1, exercise_end_at: 'not json' }), /invalid input syntax for type json|check/);
});

test('a session cannot be inserted for another person', async () => {
  await assert.rejects(insert(ana, { workout: 'W', day: 'D', duration_seconds: 1, user_id: bia }), /row-level security/);
});

test('a person who is not enrolled, or was removed, cannot insert or read', async () => {
  const gone = await person(db, 3, { removed: true });
  await ownerSession(db, gone, { workout: 'kept' });
  await assert.rejects(insert(gone, { workout: 'W', day: 'D', duration_seconds: 1 }), /row-level security/);
  assert.equal((await asUser(db, gone, (c) => c.query('select * from sessions'))).rowCount, 0);
  const stranger = uid(900);
  await assert.rejects(insert(stranger, { workout: 'W', day: 'D', duration_seconds: 1 }), /row-level security|foreign key/);
});

test("effort: only 1 to 5 or null, on the person's own session logged in the last 24 hours", async () => {
  const id = (await insert(ana, { workout: 'W', day: 'D', duration_seconds: 5 })).rows[0]?.id;
  const rate = (user: string, sessionId: number | undefined, effort: number | null) => asUser(db, user, (c) => c.query('update sessions set effort = $1 where id = $2', [effort, sessionId]));

  assert.equal((await rate(ana, id, 4)).rowCount, 1);
  assert.equal((await rate(ana, id, null)).rowCount, 1);
  for (const bad of [0, 6, -1]) await assert.rejects(rate(ana, id, bad), /violates check constraint/, String(bad));
  assert.equal((await rate(bia, id, 5)).rowCount, 0, "another person's session is not even visible to the update");
  assert.equal((await db.query('select effort from sessions where id = $1', [id])).rows[0]?.effort, null);
});

test('the 24-hour window uses the stored ISO text: 25 hours is closed, 23 hours is open', async () => {
  const old = await ownerSession(db, ana, { loggedAt: iso(25 * HOUR) });
  const recent = await ownerSession(db, ana, { loggedAt: iso(23 * HOUR) });
  const rate = (sessionId: number) => asUser(db, ana, (c) => c.query('update sessions set effort = 3 where id = $1', [sessionId]));
  assert.equal((await rate(old)).rowCount, 0);
  assert.equal((await rate(recent)).rowCount, 1);
  assert.equal((await db.query('select effort from sessions where id = $1', [old])).rows[0]?.effort, null);
});

test('only the effort column is editable: every other column and delete are refused', async () => {
  const id = (await insert(ana, { workout: 'W', day: 'D', duration_seconds: 5 })).rows[0]?.id;
  for (const set of ["workout = 'x'", "day = 'x'", 'duration_seconds = 1', "logged_at = 'x'", `user_id = '${bia}'`, 'exercise_end_at = null']) {
    await assert.rejects(
      asUser(db, ana, (c) => c.query(`update sessions set ${set} where id = $1`, [id])),
      /permission denied/,
      set,
    );
  }
  await assert.rejects(
    asUser(db, ana, (c) => c.query('delete from sessions where id = $1', [id])),
    /permission denied/,
  );
});

test('the owner connection keeps what it writes: no clock override, no clamp (functions, scripts, the copy)', async () => {
  const loggedAt = '2020-02-02T02:02:02.000Z';
  const { rows } = await db.query("insert into sessions (workout, day, duration_seconds, logged_at, user_id) values ('W','D',-5,$1,$2) returning logged_at, duration_seconds", [loggedAt, ana]);
  assert.deepEqual(rows[0], { logged_at: loggedAt, duration_seconds: -5 });
});

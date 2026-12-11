// import_sessions(): past workouts from a Strong or Hevy file, written for the caller only, at their own time,
// idempotent on the client id, with the field rules of log_session and its own limits.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, person, uid } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
});
test.after(() => db.close());

type Reply = { ok: boolean; created?: number; existing?: number; error?: string };

const call = (who: string, payload: unknown): Promise<Reply> => asUser(db, who, async (c) => (await c.query('select public.import_sessions($1::jsonb) as r', [JSON.stringify(payload)])).rows[0]?.r);

const session = (n: number, extra: Record<string, unknown> = {}) => ({
  client_id: uid(5000 + n),
  workout: 'Imported from Strong',
  day: `Morning ${n}`,
  logged_at: '2024-03-01T09:00:00.000Z',
  started_at: '2024-03-01T08:00:00.000Z',
  duration_seconds: 3600,
  exercises_done: ['pull-up'],
  sets: [
    { exercise_key: 'pull-up', set_index: 1, weight_kg: 0, reps: 8 },
    { exercise_key: 'plank', set_index: 1, weight_kg: 0, reps: null, seconds: 60 },
  ],
  ...extra,
});

test('a past session keeps its own time, its sets and the source mark; a second import of the same file writes nothing', async () => {
  const payload = { source: 'strong', sessions: [session(1), session(2, { logged_at: '2024-03-03T09:00:00.000Z', started_at: null })] };
  assert.deepEqual(await call(ana, payload), { ok: true, created: 2, existing: 0 });
  assert.deepEqual(await call(ana, payload), { ok: true, created: 0, existing: 2 });
  const { rows } = await db.query("select logged_at, imported_from, user_id from sessions where user_id = $1 and day like 'Morning %' order by day", [ana]);
  assert.deepEqual(
    rows.map((r) => [r.logged_at, r.imported_from]),
    [
      ['2024-03-01T09:00:00.000Z', 'strong'],
      ['2024-03-03T09:00:00.000Z', 'strong'],
    ],
  );
  const sets = await db.query('select count(*)::int as n from session_sets ss join sessions s on s.id = ss.session_id where s.user_id = $1 and ss.user_id = $1', [ana]);
  assert.equal(sets.rows[0]?.n, 4);
});

test("the caller's own rows only: another person's client id is theirs, and a user_id in the payload is ignored", async () => {
  const r = await call(bia, { source: 'hevy', sessions: [session(1, { user_id: ana })] });
  assert.deepEqual(r, { ok: true, created: 1, existing: 0 });
  assert.equal((await db.query("select count(*)::int as n from sessions where user_id = $1 and imported_from = 'hevy'", [bia])).rows[0]?.n, 1);
  assert.equal((await db.query("select count(*)::int as n from sessions where user_id = $1 and imported_from = 'hevy'", [ana])).rows[0]?.n, 0);
});

test('a bad payload is refused and nothing of it is written', async () => {
  const before = (await db.query('select count(*)::int as n from sessions')).rows[0]?.n;
  const many = Array.from({ length: 101 }, (_, i) => session(100 + i));
  const bad: [string, unknown, RegExp][] = [
    ['no source', { sessions: [session(9)] }, /source must be/],
    ['unknown source', { source: 'fitbod', sessions: [session(9)] }, /source must be/],
    ['no sessions', { source: 'strong', sessions: [] }, /1 to 100/],
    ['101 sessions', { source: 'strong', sessions: many }, /1 to 100/],
    ['no client id', { source: 'strong', sessions: [session(9, { client_id: null })] }, /client_id is required/],
    ['a future time', { source: 'strong', sessions: [session(9, { logged_at: '2999-01-01T00:00:00.000Z' })] }, /logged_at must be/],
    ['before 2000', { source: 'strong', sessions: [session(9, { logged_at: '1999-12-31T00:00:00.000Z' })] }, /logged_at must be/],
    ['not the app format', { source: 'strong', sessions: [session(9, { logged_at: '2024-03-01 09:00' })] }, /logged_at must be/],
    ['started before 2000', { source: 'strong', sessions: [session(9, { started_at: '1999-12-31T00:00:00.000Z' })] }, /started_at must be/],
    ['started after it ended', { source: 'strong', sessions: [session(9, { started_at: '2024-03-01T10:00:00.000Z' })] }, /started_at must be/],
    ['401 sets', { source: 'strong', sessions: [session(9, { sets: Array.from({ length: 401 }, (_, i) => ({ exercise_key: `k${i}`, set_index: 1, weight_kg: 1, reps: 1 })) })] }, /at most 400/],
    ['a set out of range', { source: 'strong', sessions: [session(9, { sets: [{ exercise_key: 'k', set_index: 51, weight_kg: 1, reps: 1 }] })] }, /check/],
    ['a weight out of range', { source: 'strong', sessions: [session(9, { sets: [{ exercise_key: 'k', set_index: 1, weight_kg: 1001, reps: 1 }] })] }, /check/],
    ['a set with neither reps nor seconds', { source: 'strong', sessions: [session(9, { sets: [{ exercise_key: 'k', set_index: 1, weight_kg: 1 }] })] }, /check/],
    ['an empty workout', { source: 'strong', sessions: [session(9, { day: ' ' })] }, /check/],
    [
      'two different sets with one number',
      {
        source: 'strong',
        sessions: [
          session(9, {
            sets: [
              { exercise_key: 'k', set_index: 1, weight_kg: 1, reps: 1 },
              { exercise_key: 'k', set_index: 1, weight_kg: 2, reps: 1 },
            ],
          }),
        ],
      },
      /two different sets/,
    ],
    // a good session first, then a bad one: the good one is rolled back too
    ['a bad second session', { source: 'strong', sessions: [session(10), session(11, { logged_at: 'x' })] }, /logged_at must be/],
  ];
  for (const [label, payload, error] of bad) await assert.rejects(call(ana, payload), error, label);
  assert.equal((await db.query('select count(*)::int as n from sessions')).rows[0]?.n, before);
});

test('without a subject it raises, and a removed person is answered not_enrolled', async () => {
  await assert.rejects(db.query("select public.import_sessions('{}'::jsonb)"), /not signed in/);
  const gone = await person(db, 3, { removed: true });
  assert.deepEqual(await call(gone, { source: 'strong', sessions: [session(1)] }), { ok: false, error: 'not_enrolled' });
});

test("remove_imported_sessions: the caller's imports from one source go with their sets; the other source, logged workouts and other people stay", async () => {
  const dee = await person(db, 5);
  const eve = await person(db, 6);
  await call(dee, { source: 'strong', sessions: [session(1), session(2)] });
  await call(dee, { source: 'hevy', sessions: [session(3)] });
  await call(eve, { source: 'strong', sessions: [session(1)] });
  await asUser(db, dee, (c) =>
    c.query('select public.log_session($1::jsonb)', [JSON.stringify({ client_id: uid(7000), workout: 'Workout 1', day: 'D', sets: [{ exercise_key: 'k', set_index: 1, weight_kg: 1, reps: 1 }] })]),
  );
  const remove = (who: string, source: unknown): Promise<Reply & { removed?: number }> =>
    asUser(db, who, async (c) => (await c.query('select public.remove_imported_sessions($1) as r', [source])).rows[0]?.r);
  assert.deepEqual(await remove(dee, 'strong'), { ok: true, removed: 2 });
  assert.deepEqual(await remove(dee, 'strong'), { ok: true, removed: 0 });
  assert.deepEqual(await remove(dee, null), { ok: false, error: 'invalid' });
  const left = async (who: string) =>
    (await db.query('select coalesce(imported_from, $2) as source, count(*)::int as n from sessions where user_id = $1 group by 1 order by 1', [who, 'app'])).rows.map((r) => [r.source, r.n]);
  assert.deepEqual(await left(dee), [
    ['app', 1],
    ['hevy', 1],
  ]);
  assert.deepEqual(await left(eve), [['strong', 1]]);
  const orphans = await db.query('select count(*)::int as n from session_sets ss where not exists (select 1 from sessions s where s.id = ss.session_id)');
  assert.equal(orphans.rows[0]?.n, 0);
  assert.equal((await db.query('select count(*)::int as n from session_sets where user_id = $1', [dee])).rows[0]?.n, 3, 'the hevy session (2 sets) and the logged one (1)');
  await assert.rejects(db.query("select public.remove_imported_sessions('strong')"), /not signed in/);
  const gone = await person(db, 7, { removed: true });
  assert.deepEqual(await remove(gone, 'strong'), { ok: false, error: 'not_enrolled' });
});

test('at most 5000 imported sessions per person: the call that would pass it writes nothing', async () => {
  const carl = await person(db, 4);
  await db.query(
    `insert into sessions (user_id, workout, day, logged_at, imported_from)
     select $1, 'W', 'D', '2020-01-01T00:00:00.000Z', 'strong' from generate_series(1, 4999)`,
    [carl],
  );
  assert.deepEqual(await call(carl, { source: 'strong', sessions: [session(1), session(2)] }), { ok: false, error: 'too_many' });
  assert.deepEqual(await call(carl, { source: 'strong', sessions: [session(1)] }), { ok: true, created: 1, existing: 0 });
  // at the cap: the same file again is only sessions the person has, so it answers `existing`; a new one is refused
  assert.deepEqual(await call(carl, { source: 'strong', sessions: [session(1)] }), { ok: true, created: 0, existing: 1 });
  assert.deepEqual(await call(carl, { source: 'strong', sessions: [session(1), session(2)] }), { ok: false, error: 'too_many' });
});

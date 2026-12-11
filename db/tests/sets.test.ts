// Migration 005: session_sets, log_session and last_sets, as a person using the Data API.

import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_DIR, migrate } from '../migrate.ts';
import { addAuthUser, asAnon, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';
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

const cid = (n: number): string => `11111111-1111-4111-8111-${String(n).padStart(12, '0')}`;
let counter = 1000;
const set = (key: string, index: number, extra: Record<string, unknown> = {}) => ({ exercise_key: key, set_index: index, weight_kg: 60, reps: 8, ...extra });
const payload = (extra: Record<string, unknown> = {}): { client_id: string; [key: string]: unknown } => ({
  client_id: cid(++counter),
  workout: 'Workout 1',
  day: 'Push',
  duration_seconds: 1800,
  sets: [],
  ...extra,
});
const log = (user: string, p: unknown) =>
  asUser(db, user, (c) => c.query('select public.log_session($1::jsonb) as r', [JSON.stringify(p)])).then((r) => r.rows[0]?.r as { id: number; created: boolean });
const count = async (table: string, where = 'true', params: unknown[] = []): Promise<number> => Number((await db.query(`select count(*)::int as n from ${table} where ${where}`, params)).rows[0]?.n);

test('log_session writes a session with its new columns and its sets, owned by the caller', async () => {
  const p = payload({
    started_at: '2026-11-01T10:00:00.000Z',
    block_id: 7,
    exercises_done: ['bench-press', 'row'],
    exercise_end_at: { Bench: '2026-11-01T10:20:00Z' },
    sets: [set('bench-press', 1), set('bench-press', 2, { weight_kg: 62.5, rpe: 8.5 }), set('row', 1, { weight_kg: 0, reps: 0 })],
  });
  const r = await log(ana, p);
  assert.equal(r.created, true);
  const s = (await db.query('select * from sessions where id = $1', [r.id])).rows[0];
  assert.equal(s?.user_id, ana);
  assert.equal(s?.client_id, p.client_id);
  assert.equal(s?.started_at, p.started_at);
  assert.equal(Number(s?.block_id), 7);
  assert.deepEqual(JSON.parse(s?.exercises_done), ['bench-press', 'row']);
  assert.deepEqual(JSON.parse(s?.exercise_end_at), p.exercise_end_at);
  const sets = (await db.query('select * from session_sets where session_id = $1 order by exercise_key, set_index', [r.id])).rows;
  assert.equal(sets.length, 3);
  assert.ok(sets.every((x) => x.user_id === ana));
  assert.deepEqual(
    sets.map((x) => Number(x.weight_kg)),
    [60, 62.5, 0],
  );
  assert.equal(Number(sets[1]?.rpe), 8.5);
});

test('idempotency: the same client_id twice creates one session and one set of sets', async () => {
  const p = payload({ sets: [set('squat', 1), set('squat', 2)] });
  const first = await log(ana, p);
  const second = await log(ana, p);
  assert.equal(first.created, true);
  assert.equal(second.created, false);
  assert.equal(second.id, first.id);
  assert.equal(await count('sessions', 'client_id = $1', [p.client_id]), 1);
  assert.equal(await count('session_sets', 'session_id = $1', [first.id]), 2);
});

test('the same client_id from two people makes two sessions (unique per person)', async () => {
  const p = payload();
  const a = await log(ana, p);
  const b = await log(bia, p);
  assert.notEqual(a.id, b.id);
  assert.equal(await count('sessions', 'client_id = $1', [p.client_id]), 2);
});

test('a retry of a call that failed halfway makes the session once', async () => {
  const bad = payload({ sets: [set('deadlift', 1), set('deadlift', 2, { reps: 101 })] });
  await assert.rejects(log(ana, bad), /violates check constraint/);
  const retried = await log(ana, { ...bad, sets: [set('deadlift', 1), set('deadlift', 2)] });
  assert.equal(retried.created, true);
  assert.equal(await count('sessions', 'client_id = $1', [bad.client_id]), 1);
});

test('payload errors: not an object, no client_id, a bad client_id, sets that are not an array', async () => {
  await assert.rejects(log(ana, [1]), /payload must be a JSON object/);
  await assert.rejects(log(ana, { workout: 'W', day: 'D' }), /client_id is required/);
  await assert.rejects(log(ana, payload({ client_id: 'nope' })), /invalid input syntax for type uuid/);
  await assert.rejects(log(ana, payload({ sets: { a: 1 } })), /sets must be an array/);
  await assert.rejects(log(ana, payload({ workout: '' })), /violates check constraint/);
  await assert.rejects(log(ana, payload({ exercises_done: { a: 1 } })), /violates check constraint/);
});

// ---------------------------------------------------------------------------
// bounds and atomicity
// ---------------------------------------------------------------------------

const BAD_SETS: [string, Record<string, unknown>][] = [
  ['weight below 0', { weight_kg: -0.5 }],
  ['weight above 1000', { weight_kg: 1000.5 }],
  ['reps below 0', { reps: -1 }],
  ['reps above 100', { reps: 101 }],
  ['rpe below 1', { rpe: 0.5 }],
  ['rpe above 10', { rpe: 10.5 }],
  ['set index 0', { set_index: 0 }],
  ['set index 51', { set_index: 51 }],
  ['an empty exercise key', { exercise_key: '  ' }],
  ['a missing weight', { weight_kg: null }],
  ['a missing reps with no seconds', { reps: null }],
  ['seconds below 0', { reps: null, seconds: -1 }],
  ['seconds above 3600', { reps: null, seconds: 3601 }],
];

for (const [label, patch] of BAD_SETS) {
  test(`bounds and atomicity: ${label} is refused and the session is rolled back`, async () => {
    const p = payload({ sets: [set('ok-key', 1), { ...set('ok-key', 2), ...patch }] });
    await assert.rejects(log(ana, p), /violates check constraint|violates not-null/);
    assert.equal(await count('sessions', 'client_id = $1', [p.client_id]), 0, 'no session');
    assert.equal(await count('session_sets', "exercise_key = 'ok-key'"), 0, 'no set');
  });
}

test('the edges are accepted: weight 0 and 1000, reps 0 and 100, rpe 1 and 10, set index 1 and 50', async () => {
  const r = await log(ana, payload({ sets: [set('edge', 1, { weight_kg: 0, reps: 0, rpe: 1 }), set('edge', 50, { weight_kg: 1000, reps: 100, rpe: 10 })] }));
  assert.equal(await count('session_sets', 'session_id = $1', [r.id]), 2);
});

test('a timed set carries seconds and no reps; bodyweight sets carry weight 0', async () => {
  const r = await log(
    ana,
    payload({
      sets: [
        { exercise_key: 'plank', set_index: 1, weight_kg: 0, reps: null, seconds: 45 },
        { exercise_key: 'plank', set_index: 2, weight_kg: 0, seconds: 3600 },
        { exercise_key: 'push-up', set_index: 1, weight_kg: 0, reps: 12 },
      ],
    }),
  );
  const rows = (await db.query('select exercise_key, set_index, weight_kg::float as w, reps, seconds from session_sets where session_id = $1 order by 1, 2', [r.id])).rows;
  assert.deepEqual(rows, [
    { exercise_key: 'plank', set_index: 1, w: 0, reps: null, seconds: 45 },
    { exercise_key: 'plank', set_index: 2, w: 0, reps: null, seconds: 3600 },
    { exercise_key: 'push-up', set_index: 1, w: 0, reps: 12, seconds: null },
  ]);
});

test('last_sets returns seconds for a timed exercise', async () => {
  await log(ana, payload({ sets: [{ exercise_key: 'hold-key', set_index: 1, weight_kg: 0, seconds: 30 }] }));
  const r = await asUser(db, ana, (c) => c.query("select * from public.last_sets(array['hold-key'])"));
  assert.equal(r.rows[0]?.seconds, 30);
  assert.equal(r.rows[0]?.reps, null);
});

test('the same set sent twice is saved once', async () => {
  const p = payload({ sets: [set('dup', 1), set('dup', 1), set('dup', 2)] });
  const r = await log(ana, p);
  assert.equal(await count('session_sets', 'session_id = $1', [r.id]), 2);
});

test('two different sets with one key and set number are refused with CS409 and roll the session back', async () => {
  const p = payload({ sets: [set('dup', 1), set('dup', 1, { reps: 9 })] });
  await assert.rejects(log(ana, p), (e: { code?: string; message?: string }) => e.code === 'CS409' && /share one exercise and set number/.test(e.message ?? ''));
  assert.equal(await count('sessions', 'client_id = $1', [p.client_id]), 0);
});

test('at most 400 sets per session: a call with 401 is refused, 400 are accepted, one more is refused', async () => {
  const many = (n: number) => Array.from({ length: n }, (_, i) => set(`k${Math.floor(i / 50)}`, (i % 50) + 1));
  const over = payload({ sets: many(401) });
  await assert.rejects(log(ana, over), /at most 400/);
  assert.equal(await count('sessions', 'client_id = $1', [over.client_id]), 0);
  const full = await log(ana, payload({ sets: many(400) }));
  assert.equal(await count('session_sets', 'session_id = $1', [full.id]), 400);
  await assert.rejects(
    asUser(db, ana, (c) => c.query("insert into session_sets (session_id, exercise_key, set_index, weight_kg, reps) values ($1, 'extra', 1, 1, 1)", [full.id])),
    /at most 400 sets/,
  );
});

test('inserts only within 24 hours of the session', async () => {
  const insertSet = (sessionId: number) =>
    asUser(db, ana, (c) => c.query("insert into session_sets (session_id, exercise_key, set_index, weight_kg, reps) values ($1, 'late', 1, 10, 5)", [sessionId]));
  const old = await ownerSession(db, ana, { loggedAt: iso(25 * HOUR) });
  const recent = await ownerSession(db, ana, { loggedAt: iso(23 * HOUR) });
  await assert.rejects(insertSet(old), /last 24 hours/);
  assert.equal((await insertSet(recent)).rowCount, 1);
});

test("a set cannot be added to another person's session or written for another person", async () => {
  const bs = await ownerSession(db, bia);
  await assert.rejects(
    asUser(db, ana, (c) => c.query("insert into session_sets (session_id, exercise_key, set_index, weight_kg, reps) values ($1, 'x', 1, 1, 1)", [bs])),
    /row-level security|last 24 hours/,
  );
  const mine = await ownerSession(db, ana);
  await assert.rejects(
    asUser(db, ana, (c) => c.query("insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) values ($1, $2, 'x', 1, 1, 1)", [bia, mine])),
    /row-level security/,
  );
});

test('the owner connection is not limited by the window (backfills)', async () => {
  const old = await ownerSession(db, ana, { loggedAt: iso(90 * 24 * HOUR) });
  await db.query("insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) values ($1, $2, 'owner', 1, 1, 1)", [ana, old]);
});

test('sets are read-only after insert and cascade with their session', async () => {
  const r = await log(ana, payload({ sets: [set('casc', 1)] }));
  await assert.rejects(
    asUser(db, ana, (c) => c.query('update session_sets set reps = 1 where session_id = $1', [r.id])),
    /permission denied/,
  );
  await assert.rejects(
    asUser(db, ana, (c) => c.query('delete from session_sets where session_id = $1', [r.id])),
    /permission denied/,
  );
  await db.query('delete from sessions where id = $1', [r.id]);
  assert.equal(await count('session_sets', 'session_id = $1', [r.id]), 0);
});

// ---------------------------------------------------------------------------
// isolation, anon, enrollment
// ---------------------------------------------------------------------------

test('isolation: each person reads only their own sets, and last_sets only their own', async () => {
  const a = await log(ana, payload({ sets: [set('iso-key', 1, { weight_kg: 50 })] }));
  const b = await log(bia, payload({ sets: [set('iso-key', 1, { weight_kg: 90 })] }));
  const seen = async (user: string) => (await asUser(db, user, (c) => c.query("select session_id::int as session_id from session_sets where exercise_key = 'iso-key'"))).rows.map((r) => r.session_id);
  assert.deepEqual(await seen(ana), [a.id]);
  assert.deepEqual(await seen(bia), [b.id]);
  const last = (user: string) => asUser(db, user, (c) => c.query("select * from public.last_sets(array['iso-key'])")).then((r) => r.rows);
  assert.deepEqual(
    (await last(ana)).map((r) => Number(r.weight_kg)),
    [50],
  );
  assert.deepEqual(
    (await last(bia)).map((r) => Number(r.weight_kg)),
    [90],
  );
  // the second call to log_session with a's client id as b does not reveal or touch a's session
  assert.equal(await count('session_sets', "exercise_key = 'iso-key'"), 2);
});

test("last_sets returns the latest session's sets per key, keys never done are absent", async () => {
  const p = await person(db, 20);
  const old = await ownerSession(db, p, { loggedAt: iso(48 * HOUR) });
  const newer = await ownerSession(db, p, { loggedAt: iso(HOUR) });
  const put = (sid: number, key: string, idx: number, w: number) =>
    db.query('insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) values ($1, $2, $3, $4, $5, 5)', [p, sid, key, idx, w]);
  await put(old, 'a', 1, 10);
  await put(old, 'a', 2, 11);
  await put(old, 'b', 1, 20);
  await put(newer, 'a', 1, 12);
  await put(newer, 'a', 2, 13);
  await put(newer, 'a', 3, 14);
  const rows = (await asUser(db, p, (c) => c.query("select * from public.last_sets(array['a', 'b', 'never'])"))).rows;
  assert.deepEqual(
    rows.map((r) => [r.exercise_key, Number(r.session_id), r.set_index, Number(r.weight_kg)]),
    [
      ['a', newer, 1, 12],
      ['a', newer, 2, 13],
      ['a', newer, 3, 14],
      ['b', old, 1, 20],
    ],
    'a comes from the newer session, b from the older one that had it',
  );
  assert.equal(typeof rows[0]?.logged_at, 'string');
  assert.deepEqual((await asUser(db, p, (c) => c.query('select * from public.last_sets(array[]::text[])'))).rows, []);
  assert.deepEqual((await asUser(db, p, (c) => c.query('select * from public.last_sets(null)'))).rows, []);
});

test('last_sets looks at 100 keys at most', async () => {
  const p = await person(db, 21);
  const s = await ownerSession(db, p);
  await db.query("insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) values ($1, $2, 'k150', 1, 1, 1), ($1, $2, 'k1', 1, 1, 1)", [p, s]);
  const keys = Array.from({ length: 150 }, (_, i) => `k${i + 1}`);
  const rows = (await asUser(db, p, (c) => c.query('select * from public.last_sets($1::text[])', [keys]))).rows;
  assert.deepEqual(
    rows.map((r) => r.exercise_key),
    ['k1'],
  );
});

test('anon has nothing: no table, no function', async () => {
  await assert.rejects(
    asAnon(db, (c) => c.query('select * from session_sets')),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query("insert into session_sets (session_id, exercise_key, set_index, weight_kg, reps) values (1, 'x', 1, 1, 1)")),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query("select public.log_session('{}'::jsonb)")),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query("select * from public.last_sets(array['x'])")),
    /permission denied/,
  );
});

test('a person who is not enrolled, was removed, or has no token subject cannot log', async () => {
  const gone = await person(db, 30, { removed: true });
  await assert.rejects(log(gone, payload()), /row-level security/);
  await assert.rejects(log(uid(901), payload()), /row-level security|foreign key/);
  const mine = await ownerSession(db, gone);
  await db.query("insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) values ($1, $2, 'x', 1, 1, 1)", [gone, mine]);
  assert.equal((await asUser(db, gone, (c) => c.query('select * from session_sets'))).rowCount, 0);
  await assert.rejects(
    asUser(db, gone, (c) => c.query("insert into session_sets (session_id, exercise_key, set_index, weight_kg, reps) values ($1, 'y', 1, 1, 1)", [mine])),
    /row-level security|last 24 hours/,
  );
  assert.deepEqual((await asUser(db, gone, (c) => c.query("select * from public.last_sets(array['x'])"))).rows, []);
});

test('log_session and last_sets are SECURITY INVOKER with an empty search_path', async () => {
  const { rows } = await db.query("select proname, prosecdef, proconfig from pg_proc where proname in ('log_session', 'last_sets') and pronamespace = 'public'::regnamespace order by 1");
  assert.equal(rows.length, 2);
  for (const r of rows) {
    assert.equal(r.prosecdef, false, r.proname);
    assert.ok(r.proconfig.includes('search_path=""'), r.proname);
  }
});

// ---------------------------------------------------------------------------
// upgrade
// ---------------------------------------------------------------------------

test('upgrade: a database that already has sessions keeps every row untouched', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mig-'));
  for (const f of readdirSync(DEFAULT_DIR).filter((n) => /^00[1-4]_/.test(n))) cpSync(join(DEFAULT_DIR, f), join(dir, f));
  const old = await makeScratchDb({ dir, auth: 'full' });
  try {
    // Only 001 to 004 are applied here, so allowed_users still keys on slug: the row names one.
    const who = uid(1);
    await addAuthUser(old, { id: who, email: 'p1@example.com' });
    await old.query("insert into allowed_users (slug, name, email, user_id) values ('p1', 'Person 1', 'p1@example.com', $1)", [who]);
    for (let i = 0; i < 3; i++) {
      await old.query("insert into sessions (workout, day, duration_seconds, logged_at, effort, exercise_end_at, user_id) values ($1, 'D', $2, $3, $4, '{}', $5)", [
        `W${i}`,
        100 + i,
        iso(i * HOUR),
        i + 1,
        who,
      ]);
    }
    await old.query("insert into sessions (workout, day, logged_at) values ('ownerless', 'D', 'x')");
    const before = (await old.query('select * from sessions order by id')).rows;
    assert.equal(before.length, 4);
    assert.deepEqual(await migrate(old), [
      '005_sets.sql',
      '006_exercise_guidance.sql',
      '007_terms.sql',
      '008_invites.sql',
      '009_export_delete.sql',
      '010_bounds.sql',
      '011_client_errors.sql',
      '012_timezone.sql',
      '013_exercise_choice.sql',
      '014_allowed_users_id.sql',
      '015_drop_slug.sql',
      '016_admin.sql',
      '017_delete_revokes_invite.sql',
      '018_terms_version_digest.sql',
    ]);
    const after = (await old.query('select * from sessions order by id')).rows;
    assert.equal(after.length, 4);
    for (const [i, row] of after.entries()) {
      assert.deepEqual(
        { ...row, started_at: undefined, block_id: undefined, exercises_done: undefined, client_id: undefined },
        { ...before[i], started_at: undefined, block_id: undefined, exercises_done: undefined, client_id: undefined },
      );
      assert.deepEqual([row.started_at, row.block_id, row.exercises_done, row.client_id], [null, null, null, null]);
    }
    // several old rows share the null client id, and the person can still log with the new function
    const r = await asUser(old, who, (c) => c.query('select public.log_session($1::jsonb) as r', [JSON.stringify(payload({ sets: [set('a', 1)] }))]));
    assert.equal(r.rows[0]?.r.created, true);
  } finally {
    await old.close();
  }
});

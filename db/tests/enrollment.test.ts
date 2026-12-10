// enrollment(): the first-sign-in bind, the id remap and the state body. The state bodies in
// fixtures/enrollment-cases.json were recorded from the JavaScript this function replaced
// (the old Netlify function) on the same seeded data.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import equipment from '../../data/equipment.json' with { type: 'json' };
import { addAuthUser, asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { Row, ScratchDb, TestQueryable } from '../testing/scratch.ts';
import { makeRlsDb, uid } from './fixtures.ts';

const REMAP_TABLES = ['sessions', 'schedules', 'schedule_history', 'preferences', 'blocks', 'session_notes', 'session_sets', 'exercise_feedback', 'exercise_exclusions', 'schedule_swaps'];
/** user_id tables that do not move with a person: allowed_users is the row itself; invite_attempts is a one-hour rate-limit log; client_errors is a short error log (bounded, no free text) that is not worth a copy of enrollment(). */
const NOT_REMAPPED = ['allowed_users', 'invite_attempts', 'client_errors'];
const CASES = JSON.parse(readFileSync(join(import.meta.dirname, 'fixtures/enrollment-cases.json'), 'utf8'));
const EQUIPMENT_KEYS = equipment.map((e) => e.key);

const OLD = uid(1);
const NEW = uid(2);
const STAMP = "to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')";

let db: ScratchDb;
test.before(async () => {
  db = await makeRlsDb();
});
test.after(async () => {
  await db.close();
});

const count = async (d: TestQueryable, table: string, where = 'true', params: unknown[] = []) => Number((await d.query(`select count(*) as n from ${table} where ${where}`, params)).rows[0]?.n);
const rowOf = async (d: TestQueryable, id: string): Promise<Row> => (await d.query('select * from allowed_users where id = $1', [id])).rows[0] ?? {};
interface EnrollArgs {
  email: string;
  userId?: string | null;
  name?: string;
  removed?: boolean;
  previous?: string | null;
}

/** Insert an allowed_users row; resolves to its generated id. */
const enroll = async (d: TestQueryable, { email, userId = null, name = 'Test', removed = false, previous = null }: EnrollArgs): Promise<string> =>
  (
    await d.query(
      `insert into allowed_users (name, email, user_id, previous_user_id, enrolled_at, removed_at)
     values ($1, $2, $3, $4, ${STAMP}, $5) returning id`,
      [name, email, userId, previous, removed ? '2026-01-01' : null],
    )
  ).rows[0]?.id as string;

/**
 * A row bound to an id that is not an auth user, like the Netlify Identity ids before the cutover. The
 * foreign key to auth.users refuses such a write, so it is made with the triggers off.
 */
const enrollLegacy = async (d: TestQueryable, args: EnrollArgs): Promise<string> => {
  await d.query('set session_replication_role = replica');
  try {
    return await enroll(d, args);
  } finally {
    await d.query('set session_replication_role = default');
  }
};

/** Call enrollment() as `userId`. The auth user must exist (see `signUp`). */
const call = (userId: string) => asUser(db, userId, (c) => c.query('select public.enrollment() as r')).then((r) => r.rows[0]?.r);

/** Register a Supabase user, confirmed by default. */
const signUp = (id: string, email: string, opts: { provider?: string; confirmed?: boolean; googleVerified?: boolean } = {}) => addAuthUser(db, { id, email, ...opts });

/** Seed every remapped table with a row owned by `userId`. */
async function seedOwned(d: TestQueryable, userId: string) {
  await d.query("insert into schedules (user_id, content, updated_at) values ($1, '{}', 'now')", [userId]);
  await d.query("insert into schedule_history (user_id, content, created_at) values ($1, '{}', 'now')", [userId]);
  await d.query("insert into preferences (user_id, goal, onboarding_complete) values ($1, 'strength', 1)", [userId]);
  await d.query("insert into sessions (workout, day, duration_seconds, logged_at, effort, user_id) values ('w', 'd', 60, 'now', 3, $1)", [userId]);
  await d.query("insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) select $1, max(id), 'bench-press', 1, 60, 8 from sessions where user_id = $1", [userId]);
  await d.query("insert into blocks (user_id, number, phase, from_date, to_date, status, created_at) values ($1, 1, 'volume', 'a', 'b', 'archived', 'now')", [userId]);
  await d.query("insert into session_notes (user_id, text, created_at) values ($1, 'note', 'now')", [userId]);
  await d.query("insert into exercise_feedback (user_id, exercise_id, exercise_name, rating) values ($1, 'squat', 'Squat', 1)", [userId]);
  await d.query("insert into exercise_exclusions (user_id, exercise_id, exercise_name, reason) values ($1, 'squat', 'Squat', 'asked')", [userId]);
  await d.query("insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) values ($1, 1, 0, 0, 'squat', 'lunge')", [userId]);
}

// ---------------------------------------------------------------------------
// binding
// ---------------------------------------------------------------------------

test('a pending row is bound on first sight, with an empty preferences row, and a second call changes nothing', async () => {
  const ana = await enroll(db, { email: 'ana@example.com', name: 'Ana' });
  await signUp(uid(11), 'ana@example.com');
  const first = await call(uid(11));
  assert.deepEqual(first, { state: 'needs_preferences', name: 'Ana' });
  assert.equal((await rowOf(db, ana)).user_id, uid(11));
  assert.equal(await count(db, 'preferences', 'user_id = $1', [uid(11)]), 1);
  const before = await rowOf(db, ana);
  assert.deepEqual(await call(uid(11)), first);
  assert.deepEqual(await rowOf(db, ana), before);
  assert.equal(await count(db, 'preferences', 'user_id = $1', [uid(11)]), 1);
});

test('a removed row is never bound, whatever the id', async () => {
  const gone = await enroll(db, { email: 'gone@example.com', name: 'Gone', removed: true });
  await signUp(uid(12), 'gone@example.com');
  assert.deepEqual(await call(uid(12)), { state: 'removed', name: 'Gone' });
  assert.equal((await rowOf(db, gone)).user_id, null);
  assert.equal(await count(db, 'preferences', 'user_id = $1', [uid(12)]), 0);
});

test('an email that is not enrolled is unknown and creates nothing', async () => {
  await signUp(uid(30), 'nobody@example.com');
  const prefsBefore = await count(db, 'preferences');
  assert.deepEqual(await call(uid(30)), { state: 'unknown' });
  assert.equal(await count(db, 'preferences'), prefsBefore);
});

test('email matching ignores case and surrounding spaces but not Gmail dots or plus aliases', async () => {
  await enroll(db, { email: '  Ana2@Example.COM ' });
  await signUp(uid(31), 'ana2@example.com');
  assert.equal((await call(uid(31))).state, 'needs_preferences');

  const bia = await enroll(db, { email: 'bia.silva@gmail.com' });
  await signUp(uid(32), 'biasilva@gmail.com');
  await signUp(uid(33), 'bia.silva+gym@gmail.com');
  assert.equal((await call(uid(32))).state, 'unknown');
  assert.equal((await call(uid(33))).state, 'unknown');
  assert.equal((await rowOf(db, bia)).user_id, null);
});

test('an old id is remapped across every table in one transaction, with no foreign-key violation', async () => {
  const carl = await enrollLegacy(db, { email: 'carl@example.com', userId: OLD });
  await seedOwned(db, OLD);
  await db.query("insert into sessions (workout, day, duration_seconds, logged_at) values ('legacy', 'd', 60, 'now')");
  await signUp(NEW, 'carl@example.com');

  const r = await call(NEW);
  assert.equal(r.state, 'active');
  assert.equal(r.error, undefined);
  const row = await rowOf(db, carl);
  assert.equal(row.user_id, NEW);
  assert.equal(row.previous_user_id, OLD);
  for (const table of REMAP_TABLES) {
    assert.equal(await count(db, table, 'user_id = $1', [OLD]), 0, `${table}: nothing left on the old id`);
    assert.ok((await count(db, table, 'user_id = $1', [NEW])) >= 1, `${table}: moved to the new id`);
  }
  assert.equal(await count(db, 'schedules', 'user_id not in (select user_id from allowed_users where user_id is not null)'), 0);
  assert.equal(await count(db, 'sessions', 'user_id is null'), 1, 'sessions without an owner are not touched');
  assert.equal(await count(db, 'allowed_users', 'user_id = $1', [OLD]), 0);
});

test('a row already on the new id for preferences or schedules rolls the whole remap back', async () => {
  for (const table of ['preferences', 'schedules']) {
    const d = await makeRlsDb();
    try {
      const a = uid(50);
      const b = uid(51);
      await addAuthUser(d, { id: b, email: 'carl@example.com' });
      const carl = await enrollLegacy(d, { email: 'carl@example.com', userId: a });
      await seedOwned(d, a);
      if (table === 'preferences') await d.query('insert into preferences (user_id) values ($1)', [b]);
      else {
        await d.query('set session_replication_role = replica');
        await d.query("insert into schedules (user_id, content, updated_at) values ($1, '{}', 'now')", [b]);
        await d.query('set session_replication_role = default');
      }
      await assert.rejects(
        asUser(d, b, (c) => c.query('select public.enrollment()')),
        /duplicate key|unique|constraint/i,
        table,
      );
      const row = await rowOf(d, carl);
      assert.equal(row.user_id, a, `${table}: still on the old id`);
      assert.equal(row.previous_user_id, null);
      assert.equal(await count(d, 'sessions', 'user_id = $1', [b]), 0, `${table}: sessions did not move either`);
      for (const t of REMAP_TABLES) assert.ok((await count(d, t, 'user_id = $1', [a])) >= 1, `${table}: ${t} kept its old rows`);
    } finally {
      await d.close();
    }
  }
});

test('two first calls back to back end in the same state: the second changes nothing', async () => {
  const race = await enroll(db, { email: 'race@example.com' });
  await signUp(uid(60), 'race@example.com');
  const a = await call(uid(60));
  const rowAfterFirst = await rowOf(db, race);
  const b = await call(uid(60));
  assert.deepEqual(a, b);
  assert.deepEqual(await rowOf(db, race), rowAfterFirst);
  assert.equal(await count(db, 'preferences', 'user_id = $1', [uid(60)]), 1);
});

test('a second live account for the same address is refused and nothing moves', async () => {
  await signUp(uid(61), 'dual@example.com');
  await signUp(uid(62), 'dual@example.com');
  const dual = await enroll(db, { email: 'dual@example.com', userId: uid(61) });
  await seedOwned(db, uid(61));
  const before = await rowOf(db, dual);
  assert.deepEqual(await call(uid(62)), { error: 'account_conflict' });
  assert.deepEqual(await rowOf(db, dual), before);
  assert.equal(await count(db, 'preferences', 'user_id = $1', [uid(62)]), 0, 'the refused sign-in gets no preferences row');
  for (const t of REMAP_TABLES) {
    assert.ok((await count(db, t, 'user_id = $1', [uid(61)])) >= 1, `${t}: still on the first account`);
    assert.equal(await count(db, t, 'user_id = $1', [uid(62)]), 0, `${t}: nothing on the second`);
  }
});

test('an id that is not an auth user moves once, with all its data; a third account is refused and creates nothing', async () => {
  await signUp(uid(65), 'once@example.com');
  await signUp(uid(66), 'once@example.com');
  const once = await enrollLegacy(db, { email: 'once@example.com', userId: uid(64) });
  await seedOwned(db, uid(64));
  assert.equal((await call(uid(65))).error, undefined);
  for (const t of REMAP_TABLES) {
    assert.ok((await count(db, t, 'user_id = $1', [uid(65)])) >= 1, `${t}: moved to the new account`);
    assert.equal(await count(db, t, 'user_id = $1', [uid(64)]), 0, `${t}: nothing left on the old id`);
  }
  assert.deepEqual(await call(uid(66)), { error: 'account_conflict' });
  const row = await rowOf(db, once);
  assert.equal(row.user_id, uid(65));
  assert.equal(row.previous_user_id, uid(64));
  assert.equal(await count(db, 'preferences', 'user_id = $1', [uid(66)]), 0, 'the refused sign-in gets no preferences row');
});

// ---------------------------------------------------------------------------
// the confirmation guard: nothing is written unless the address is confirmed
// ---------------------------------------------------------------------------

const snapshot = async (d: TestQueryable) => {
  const out: Record<string, Row[]> = {};
  for (const t of [...REMAP_TABLES, 'allowed_users']) out[t] = (await d.query(`select * from ${t} order by 1, 2`)).rows;
  return out;
};

test('an unconfirmed address, a provider other than google or email, or an unverified Google address stops the change before anything is written', async () => {
  const cases: [string, { provider?: string; confirmed?: boolean; googleVerified?: boolean }][] = [
    ['unconfirmed email', { confirmed: false }],
    ['phone provider', { provider: 'phone' }],
    ['unverified google', { provider: 'google', googleVerified: false }],
  ];
  for (const [label, opts] of cases) {
    for (const pending of [true, false]) {
      const d = await makeRlsDb();
      try {
        await enrollLegacy(d, { email: 'g@example.com', userId: pending ? null : uid(70) });
        // a different id signs in with a bad confirmation
        await addAuthUser(d, { id: uid(71), email: 'g@example.com', ...opts });
        if (!pending) await seedOwned(d, uid(70));
        const before = await snapshot(d);
        const r = await asUser(d, uid(71), (c) => c.query('select public.enrollment() as r')).then((x) => x.rows[0]?.r);
        assert.deepEqual(r, { error: 'email_not_verified' }, `${label} (${pending ? 'pending' : 'remap'})`);
        assert.deepEqual(await snapshot(d), before, `${label}: nothing written`);
      } finally {
        await d.close();
      }
    }
  }
});

test("a verified Google address binds; the person's own already-bound id needs no confirmation", async () => {
  await enroll(db, { email: 'gg@example.com' });
  await signUp(uid(72), 'gg@example.com', { provider: 'google', googleVerified: true });
  assert.equal((await call(uid(72))).state, 'needs_preferences');
  // Bound already: even if the confirmation were revoked later, reading the state is not a change.
  await db.query('update auth.users set email_confirmed_at = null where id = $1', [uid(72)]);
  assert.equal((await call(uid(72))).state, 'needs_preferences');
});

test('a row released by the old re-enrol command (no id, a previous id) is remapped from the previous id', async () => {
  const d = await makeRlsDb();
  try {
    await addAuthUser(d, { id: OLD, email: 're@example.com' });
    await addAuthUser(d, { id: NEW, email: 're@example.com' });
    const re = await enroll(d, { email: 're@example.com', userId: OLD });
    await seedOwned(d, OLD);
    await d.query('delete from schedules where user_id = $1', [OLD]);
    await d.query('update allowed_users set previous_user_id = $1, user_id = null where id = $2', [OLD, re]);
    const r = await asUser(d, NEW, (c) => c.query('select public.enrollment() as r')).then((x) => x.rows[0]?.r);
    assert.equal(r.error, undefined);
    const row = await rowOf(d, re);
    assert.deepEqual([row.user_id, row.previous_user_id], [NEW, OLD]);
    for (const table of REMAP_TABLES) {
      assert.equal(await count(d, table, 'user_id = $1', [OLD]), 0, table);
      if (table !== 'schedules') assert.ok((await count(d, table, 'user_id = $1', [NEW])) >= 1, table);
    }
  } finally {
    await d.close();
  }
});

test('every table with a user_id column is remapped by the function or explicitly allowed', async () => {
  const { rows } = await db.query("select distinct table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id'");
  const def = (await db.query("select pg_get_functiondef('public.enrollment()'::regprocedure) as d")).rows[0]?.d;
  const missing = rows.map((r) => r.table_name).filter((t) => !NOT_REMAPPED.includes(t) && !def.includes(`'${t}'`));
  assert.deepEqual(missing, [], `these tables have a user_id column and enrollment() does not move them: ${missing.join(', ')}`);
  assert.deepEqual(
    [...REMAP_TABLES].sort(),
    rows
      .map((r) => r.table_name)
      .filter((t) => !NOT_REMAPPED.includes(t))
      .sort(),
    "the function's list is the ten remapped tables",
  );
});

// ---------------------------------------------------------------------------
// identity comes only from auth
// ---------------------------------------------------------------------------

test("enrollment() takes no argument, and a person cannot bind or read someone else's row", async () => {
  const proc = (await db.query("select pronargs from pg_proc where proname = 'enrollment'")).rows;
  assert.deepEqual(proc, [{ pronargs: 0 }]);
  const victim = await enroll(db, { email: 'victim@example.com', name: 'Victim' });
  await signUp(uid(80), 'attacker@example.com');
  assert.deepEqual(await call(uid(80)), { state: 'unknown' });
  assert.equal((await rowOf(db, victim)).user_id, null);
});

test('no subject, no auth user behind the subject, and anon are all refused', async () => {
  await assert.rejects(
    asNobody(db, (c) => c.query('select public.enrollment()')),
    /not signed in/,
  );
  await assert.rejects(
    asUser(db, uid(999), (c) => c.query('select public.enrollment()')),
    /not signed in/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query('select public.enrollment()')),
    /permission denied/,
  );
});

// ---------------------------------------------------------------------------
// the state body, as recorded from the old Netlify function on the same data
// ---------------------------------------------------------------------------

/** Seed values may name the catalog size or an age in hours (the fixture is time-independent). */
const resolveSeed = (v: unknown): unknown => {
  if (v === '$catalog') return EQUIPMENT_KEYS.length;
  if (v === '$catalog+5') return EQUIPMENT_KEYS.length + 5;
  if (v !== null && typeof v === 'object' && '$hoursAgo' in v) {
    return new Date(Date.now() - Number((v as { $hoursAgo: number }).$hoursAgo) * 3600 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  }
  return v;
};

const profileRow = (over: Record<string, unknown> = {}) => ({
  experience: 'intermediate',
  goal: 'powerbuilding',
  days_min: 3,
  days_max: 3,
  session_minutes: 60,
  equipment_json: JSON.stringify(['dumbbells', 'barbell']),
  equipment_catalog_size: EQUIPMENT_KEYS.length,
  ...over,
});

async function seedState(d: TestQueryable, id: string, { prefs, schedule = false, removed = false }: { prefs?: Record<string, unknown>; schedule?: boolean; removed?: boolean }) {
  await enroll(d, { email: `${id}@example.com`, userId: id, name: 'Pat', removed });
  if (prefs) {
    const cols = Object.keys(prefs);
    await d.query(`insert into preferences (user_id, ${cols.join(', ')}) values ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')})`, [id, ...cols.map((c) => resolveSeed(prefs[c]))]);
  }
  if (schedule) await d.query("insert into schedules (user_id, content, updated_at) values ($1, '{}', 'now')", [id]);
}

test('the state body is the recorded one for every branch', async () => {
  assert.ok(CASES.states.length >= 20);
  for (const [i, { label, seed, expected }] of CASES.states.entries()) {
    const id = uid(1000 + i);
    await addAuthUser(db, { id, email: `${id}@example.com` });
    await seedState(db, id, seed);
    assert.deepEqual(await call(id), expected, label);
  }
});

test('a person who is not on the list is unknown', async () => {
  const id = uid(2000);
  await addAuthUser(db, { id, email: `${id}@example.com` });
  assert.deepEqual(await call(id), CASES.unknown);
  assert.deepEqual(CASES.unknown, { state: 'unknown' });
});

test('a pending person and a remapped person reach the recorded state', async () => {
  for (const { label, local, bound, expected } of CASES.extra) {
    const oldId = uid(3000 + (bound ? 1 : 0));
    const newId = uid(3010 + (bound ? 1 : 0));
    const email = `${local}@example.com`;
    await addAuthUser(db, { id: newId, email });
    await enrollLegacy(db, { email, userId: bound ? oldId : null, name: 'N' });
    if (bound) {
      await db.query("insert into preferences (user_id, goal, onboarding_complete, submitted_at) values ($1, 'strength', 1, $2)", [oldId, resolveSeed({ $hoursAgo: 100 })]);
      await db.query("insert into schedules (user_id, content, updated_at) values ($1, '{}', 'now')", [oldId]);
    }
    assert.deepEqual(await call(newId), expected, label);
  }
});

test('no body carries the old reenrolled flag', async () => {
  const id = uid(4000);
  await addAuthUser(db, { id, email: `${id}@example.com` });
  await seedState(db, id, { prefs: { ...profileRow(), onboarding_complete: 1 }, schedule: true });
  await db.query("update allowed_users set reenrolled_at = '2026-01-01' where user_id = $1", [id]);
  assert.equal('reenrolled' in (await call(id)), false);
});

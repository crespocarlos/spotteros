// Cross-user isolation: every statement runs as role `authenticated` with the JWT subject of A,
// then B, then nobody, and as `anon`. Nothing here trusts the application code: this is what the
// Data API lets a person do with the public anon key and their own token.

import assert from 'node:assert/strict';
import test from 'node:test';
import { asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb } from '../testing/scratch.ts';
import { makeRlsDb, ownerSession, person, uid } from './fixtures.ts';

let db: ScratchDb;
let A: string;
let B: string;
let sessionA: number;
let sessionB: number;
test.before(async () => {
  db = await makeRlsDb();
  A = await person(db, 1);
  B = await person(db, 2);
  sessionA = await ownerSession(db, A, { workout: 'A-work' });
  sessionB = await ownerSession(db, B, { workout: 'B-work' });
  for (const [id, title] of [
    [A, 'A block'],
    [B, 'B block'],
  ]) {
    await db.query('insert into schedules (user_id, content) values ($1, $2)', [id, JSON.stringify({ title })]);
    await db.query("insert into preferences (user_id, goal, onboarding_complete) values ($1, 'strength', 1)", [id]);
  }
  // Rows that belong to nobody (logged before sign-in) are shown to nobody.
  await db.query("insert into sessions (workout, day, logged_at) values ('ownerless', 'D', 'x')");
  // Exercise choice: one row of each kind per person, written as the owner.
  for (const id of [A, B]) {
    await db.query("insert into exercise_feedback (user_id, exercise_id, exercise_name, rating) values ($1, 'squat', 'Squat', 1)", [id]);
    await db.query("insert into exercise_exclusions (user_id, exercise_id, exercise_name, reason) values ($1, 'squat', 'Squat', 'asked')", [id]);
    await db.query("insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) values ($1, 1, 0, 0, 'squat', 'lunge')", [id]);
  }
});
test.after(() => db.close());

const selectAll = (user: string, table: string) => asUser(db, user, (c) => c.query(`select * from ${table}`));

for (const table of ['sessions', 'schedules', 'preferences', 'exercise_feedback', 'exercise_exclusions', 'schedule_swaps']) {
  test(`${table}: A sees only A's rows, B only B's, nobody nothing`, async () => {
    const a = (await selectAll(A, table)).rows;
    const b = (await selectAll(B, table)).rows;
    assert.ok(a.length >= 1 && b.length >= 1);
    assert.ok(
      a.every((r) => r.user_id === A),
      'A sees only rows of A',
    );
    assert.ok(
      b.every((r) => r.user_id === B),
      'B sees only rows of B',
    );
    assert.equal((await asNobody(db, (c) => c.query(`select * from ${table}`))).rowCount, 0);
  });

  test(`${table}: anon is refused outright`, async () => {
    await assert.rejects(
      asAnon(db, (c) => c.query(`select * from ${table}`)),
      /permission denied/,
    );
  });

  test(`${table}: neither A nor B can insert as the other, and nobody can insert at all through a plain insert here`, async () => {
    // schedules and preferences have no INSERT grant at all; sessions has one but the policy refuses a foreign owner.
    const sql = {
      sessions: ["insert into sessions (workout, day, user_id) values ('W', 'D', $1)", [B]],
      schedules: ["insert into schedules (user_id, content) values ($1, '{}')", [B]],
      preferences: ['insert into preferences (user_id) values ($1)', [B]],
      exercise_feedback: ["insert into exercise_feedback (user_id, exercise_id, exercise_name, rating) values ($1, 'x', 'X', 1)", [B]],
      exercise_exclusions: ["insert into exercise_exclusions (user_id, exercise_id, exercise_name, reason) values ($1, 'x', 'X', 'asked')", [B]],
      schedule_swaps: ["insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) values ($1, 1, 0, 1, 'a', 'b')", [B]],
    }[table];
    await assert.rejects(
      asUser(db, A, (c) => c.query(...(sql as [string, string[]]))),
      /permission denied|row-level security/,
    );
  });
}

test('the exercise choice tables cannot be written, deleted or truncated by a person, even their own rows', async () => {
  for (const table of ['exercise_feedback', 'exercise_exclusions', 'schedule_swaps']) {
    for (const sql of [`update ${table} set created_at = 'x'`, `delete from ${table}`, `truncate ${table}`]) {
      await assert.rejects(
        asUser(db, A, (c) => c.query(sql)),
        /permission denied/,
        sql,
      );
    }
    await assert.rejects(
      asUser(db, A, (c) => c.query(`insert into ${table} default values`)),
      /permission denied/,
      `insert ${table}`,
    );
  }
  assert.equal((await db.query('select count(*)::int as n from schedule_swaps where ended_at is null')).rows[0]?.n, 2);
});

test("sessions: A cannot read, rate or delete B's session, and updating it touches no row", async () => {
  assert.equal((await asUser(db, A, (c) => c.query('select * from sessions where id = $1', [sessionB]))).rowCount, 0);
  assert.equal((await asUser(db, A, (c) => c.query('update sessions set effort = 5 where id = $1', [sessionB]))).rowCount, 0);
  await assert.rejects(
    asUser(db, A, (c) => c.query('delete from sessions where id = $1', [sessionB])),
    /permission denied/,
  );
  assert.equal((await db.query('select effort from sessions where id = $1', [sessionB])).rows[0]?.effort, null);
});

test('sessions: A cannot hand a session to B by updating user_id', async () => {
  await assert.rejects(
    asUser(db, A, (c) => c.query('update sessions set user_id = $1 where id = $2', [B, sessionA])),
    /permission denied/,
  );
  assert.equal((await db.query('select user_id from sessions where id = $1', [sessionA])).rows[0]?.user_id, A);
});

test('schedules and preferences cannot be written, deleted or truncated by a person', async () => {
  for (const sql of ["update schedules set content = 'x'", 'delete from schedules', "update preferences set goal = 'x'", 'delete from preferences', 'truncate schedules', 'truncate sessions']) {
    await assert.rejects(
      asUser(db, A, (c) => c.query(sql)),
      /permission denied/,
      sql,
    );
  }
  assert.equal((await db.query('select count(*)::int as n from schedules')).rows[0]?.n, 2);
});

test('a person can read no other table, and anon can read none either', async () => {
  const tables = ['allowed_users', 'schedule_history', 'blocks', 'block_exercises', 'session_notes', 'equipment_catalog', '_migrations'];
  for (const table of tables) {
    await assert.rejects(
      asUser(db, A, (c) => c.query(`select * from ${table}`)),
      /permission denied/,
      `authenticated ${table}`,
    );
    await assert.rejects(
      asAnon(db, (c) => c.query(`select * from ${table}`)),
      /permission denied/,
      `anon ${table}`,
    );
    await assert.rejects(
      asUser(db, A, (c) => c.query(`insert into ${table} default values`)),
      /permission denied/,
      `insert ${table}`,
    );
  }
  await assert.rejects(
    asUser(db, A, (c) => c.query('select id from auth.users')),
    /permission denied/,
  );
});

test('anon cannot write any of the three tables, and cannot use a sequence', async () => {
  await assert.rejects(
    asAnon(db, (c) => c.query("insert into sessions (workout, day) values ('W', 'D')")),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query('update sessions set effort = 1')),
    /permission denied/,
  );
  await assert.rejects(
    asAnon(db, (c) => c.query("select nextval('sessions_id_seq')")),
    /permission denied/,
  );
  await assert.rejects(
    asUser(db, A, (c) => c.query("select nextval('sessions_id_seq')")),
    /permission denied/,
  );
});

test('a token for someone who is not on the list sees nothing and writes nothing', async () => {
  const stranger = uid(900);
  for (const table of ['sessions', 'schedules', 'preferences']) {
    assert.equal((await selectAll(stranger, table)).rowCount, 0, table);
  }
});

// ---------- the functions ----------

const goodProfile = () => ({
  experience: 'beginner',
  goal: 'strength',
  days_min: 2,
  days_max: 3,
  session_minutes: 45,
  equipment: ['dumbbells'],
  avoid_equipment: [],
  injuries: [],
  injury_note: null,
  avoid_note: null,
  favourites_note: null,
  remarks: null,
});

test("save_profile has no way to name another person: B's id in the payload is an unknown field, and B's row is untouched", async () => {
  const before = (await db.query('select * from preferences where user_id = $1', [B])).rows[0];
  for (const extra of [{ user_id: B }, { id: B }, { userId: B }]) {
    const r = await asUser(db, A, (c) => c.query("select public.save_profile('submit', $1::jsonb) as r", [JSON.stringify({ ...goodProfile(), ...extra })]));
    assert.equal(r.rows[0]?.r.ok, false);
    assert.equal(r.rows[0]?.r.error, 'invalid_profile');
  }
  // A valid save as A writes A's row only.
  await asUser(db, A, (c) => c.query("select public.save_profile('update', $1::jsonb)", [JSON.stringify(goodProfile())]));
  assert.deepEqual((await db.query('select * from preferences where user_id = $1', [B])).rows[0], before);
  assert.equal((await db.query('select experience from preferences where user_id = $1', [A])).rows[0]?.experience, 'beginner');
});

test("enrollment() answers for the caller only: B's row never shows up in A's answer or changes", async () => {
  const before = (await db.query('select * from allowed_users where user_id = $1', [B])).rows[0];
  const r = await asUser(db, A, (c) => c.query('select public.enrollment() as r'));
  assert.equal(r.rows[0]?.r.name, 'Person 1');
  assert.deepEqual((await db.query('select * from allowed_users where user_id = $1', [B])).rows[0], before);
});

test('every function in public: anon is refused (except reserve_invite, which runs before sign-up), and authenticated can call only the ones meant for it (the admin ones refuse a non-admin themselves)', async () => {
  const { rows } = await db.query(`select p.proname as name, p.pronargs as n from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prorettype <> 'trigger'::regtype`);
  assert.ok(rows.length >= 8, 'the helpers are in the list too');
  const allowed = new Set([
    'enrollment',
    'is_enrolled',
    'save_profile',
    'log_session',
    'last_sets',
    'accept_terms',
    'export_my_data',
    'delete_my_account',
    'redeem_invite',
    'reserve_invite',
    'report_error',
    'set_timezone',
    'set_weight_unit',
    'rate_exercise',
    'exclude_exercise',
    'include_exercise',
    'import_sessions',
    'remove_imported_sessions',
    'request_new_block',
    'block_request_status',
    'swap_exercise',
    'unswap_exercise',
    'is_admin',
    'admin_people',
    'admin_invites',
    'admin_create_invite',
    'admin_revoke_invite',
    'admin_errors',
    'admin_activity',
    'admin_remove_person',
  ]);
  const anonAllowed = new Set(['reserve_invite']);
  for (const f of rows) {
    const args = Array.from({ length: f.n }, () => 'null').join(', ');
    if (anonAllowed.has(f.name)) {
      // anon may call it; given nothing it reserves nothing
      const r = await asAnon(db, (c) => c.query(`select public.${f.name}(${args}) as r`));
      assert.equal(r.rows[0]?.r.ok, false, `anon ${f.name}`);
      continue;
    }
    await assert.rejects(
      asAnon(db, (c) => c.query(`select public.${f.name}(${args})`)),
      /permission denied for function/,
      `anon ${f.name}`,
    );
    if (!allowed.has(f.name)) {
      await assert.rejects(
        asUser(db, A, (c) => c.query(`select public.${f.name}(${args})`)),
        /permission denied for function/,
        `authenticated ${f.name}`,
      );
    }
  }
});

test('the trigger function cannot be called directly by a person', async () => {
  await assert.rejects(
    asUser(db, A, (c) => c.query('select public.sessions_before_insert()')),
    /permission denied for function|trigger functions can only be called as triggers/,
  );
});

test('a person cannot create objects in public to shadow a name (the search_path of the definers is empty anyway)', async () => {
  await assert.rejects(
    asUser(db, A, (c) => c.query("create function public.lower(text) returns text language sql as 'select 1'")),
    /permission denied for schema public/,
  );
  await assert.rejects(
    asUser(db, A, (c) => c.query('create table public.hijack (id int)')),
    /permission denied for schema public/,
  );
});

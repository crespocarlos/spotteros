// export_my_data() and delete_my_account(): everything of one person, nothing of anyone else, the
// table list read from the catalog, and the auth delete that may be refused.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_DIR } from '../migrate.ts';
import { asAnon, asNobody, asUser } from '../testing/auth-stub.ts';
import type { Row, ScratchDb, TestQueryable } from '../testing/scratch.ts';
import { makeRlsDb, ownerSession, person, uid } from './fixtures.ts';

let db: ScratchDb;
let ana: string;
let bia: string;
test.before(async () => {
  db = await makeRlsDb();
  ana = await person(db, 1);
  bia = await person(db, 2);
  await seed(db, ana, 'p1');
  await seed(db, bia, 'p2');
});
test.after(() => db.close());

/** One row in every table that holds a person's data. */
async function seed(d: ScratchDb, who: string, label: string): Promise<void> {
  await d.query("insert into schedules (user_id, content) values ($1, '{}')", [who]);
  await d.query("insert into schedule_history (user_id, content) values ($1, '{}')", [who]);
  await d.query("insert into preferences (user_id, goal, onboarding_complete) values ($1, 'strength', 1)", [who]);
  const sid = await ownerSession(d, who, { workout: `W-${label}` });
  await d.query("insert into session_sets (user_id, session_id, exercise_key, set_index, weight_kg, reps) values ($1, $2, 'bench', 1, 60, 8)", [who, sid]);
  await d.query('insert into session_notes (user_id, text) values ($1, $2)', [who, `note ${label}`]);
  const b = await d.query("insert into blocks (user_id, number, phase, from_date, to_date, status) values ($1, 1, 'volume', 'a', 'b', 'active') returning id::int as id", [who]);
  await d.query("insert into block_exercises (block_id, day_index, slot_index, exercise_id, role, pattern, sets) values ($1, 0, 0, 'x', 'main', 'p', 3)", [b.rows[0]?.id]);
  await d.query('insert into invite_attempts (user_id, email_key) values ($1, $2)', [who, `${label}@example.com`]);
  await d.query("insert into exercise_feedback (user_id, exercise_id, exercise_name, rating, note) values ($1, 'x', 'X', -1, $2)", [who, `fb ${label}`]);
  await d.query("insert into exercise_exclusions (user_id, exercise_id, exercise_name, reason) values ($1, 'x', 'X', 'hurts')", [who]);
  await d.query("insert into schedule_swaps (user_id, block_id, day_index, slot_index, from_exercise_id, to_exercise_id) values ($1, $2, 0, 0, 'x', 'y')", [who, b.rows[0]?.id]);
}

/** The exercise choice tables (013): exported and deleted with the person. */
const CHOICE_TABLES = ['exercise_feedback', 'exercise_exclusions', 'schedule_swaps'];

const call = (who: string, fn: string): Promise<Row> => asUser(db, who, async (c: TestQueryable) => (await c.query(`select public.${fn}() as r`)).rows[0]?.r);
const count = async (table: string, where = 'true', params: unknown[] = []) => Number((await db.query(`select count(*) as n from ${table} where ${where}`, params)).rows[0]?.n);

const userIdTables = async (d: ScratchDb): Promise<string[]> =>
  (await d.query("select distinct table_name from information_schema.columns where table_schema = 'public' and column_name = 'user_id' and table_name <> 'allowed_users' order by 1")).rows.map(
    (r) => r.table_name,
  );

test('the export holds the account and every row of the caller, in every table with a user_id column, and nothing of anyone else', async () => {
  const doc = await call(ana, 'export_my_data');
  const row = (await db.query('select id, name, email from allowed_users where user_id = $1', [ana])).rows[0];
  assert.equal(doc.account.id, row?.id, 'the account block carries the allowed_users id');
  assert.equal(doc.account.name, row?.name);
  assert.equal(doc.account.email, 'p1@example.com');
  assert.match(doc.exported_at, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.deepEqual(Object.keys(doc.tables).sort(), [...(await userIdTables(db)), 'block_exercises', 'invites'].sort(), 'one entry per table found in the catalog, plus block_exercises and invites');
  for (const rows of Object.values(doc.tables) as Record<string, unknown>[][]) {
    for (const r of rows) assert.ok(!('user_id' in r) || r.user_id === ana, 'only the caller rows');
  }
  assert.equal(doc.tables.sessions.length, 1);
  assert.equal(doc.tables.sessions[0].workout, 'W-p1');
  assert.equal(doc.tables.session_sets.length, 1);
  assert.equal(doc.tables.block_exercises.length, 1);
  assert.equal(doc.tables.preferences[0].goal, 'strength');
  for (const t of CHOICE_TABLES) assert.equal(doc.tables[t]?.length, 1, `${t} is exported`);
  assert.equal(doc.tables.exercise_feedback[0].note, 'fb p1');
  assert.ok(!JSON.stringify(doc).includes('W-p2'));
  assert.ok(!JSON.stringify(doc).includes('p2@example.com'));
});

test('a table added later with a user_id column is exported', async () => {
  const d = await makeRlsDb();
  try {
    const who = await person(d, 7);
    await d.query('create table later_thing (user_id uuid not null, note text)');
    await d.query("insert into later_thing values ($1, 'hello')", [who]);
    const doc = await asUser(d, who, async (c) => (await c.query('select public.export_my_data() as r')).rows[0]?.r);
    assert.deepEqual(doc.tables.later_thing, [{ user_id: who, note: 'hello' }]);
    const res = await asUser(d, who, async (c) => (await c.query('select public.delete_my_account() as r')).rows[0]?.r);
    assert.equal(res.deleted.later_thing, 1);
    assert.equal(Number((await d.query('select count(*) as n from later_thing')).rows[0]?.n), 0);
  } finally {
    await d.close();
  }
});

test('every catalog table with a user_id column is listed or swept, and no swept table is a parent of a listed one', async () => {
  const sql = readFileSync(join(DEFAULT_DIR, '009_export_delete.sql'), 'utf8');
  const ordered = /ordered\s+constant text\[\] := array\[([^\]]+)\]/.exec(sql)?.[1] ?? '';
  const listed = [...ordered.matchAll(/'([a-z_]+)'/g)].map((m) => m[1] as string);
  const catalog = await userIdTables(db);
  for (const t of listed) assert.ok(catalog.includes(t), `${t} is listed but has no user_id column`);
  const swept = catalog.filter((t) => !listed.includes(t));
  // the sweep runs first, so a swept table that references a listed one is fine; a listed table that
  // references a swept one is not (the parent would go first): fail so the table is added to the list.
  const fks = (await db.query("select conrelid::regclass::text as child, confrelid::regclass::text as parent from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace")).rows;
  for (const fk of fks) {
    const parent = String(fk.parent).replace(/^public\./, '');
    const child = String(fk.child).replace(/^public\./, '');
    assert.ok(!(swept.includes(parent) && [...listed, 'block_exercises'].includes(child)), `${parent} is swept but ${child} (listed) references it: add ${parent} to the order, children first`);
  }
  // listed order: children first
  assert.ok(listed.indexOf('session_sets') < listed.indexOf('sessions'));
  assert.ok(listed.indexOf('sessions') < listed.indexOf('session_notes'));
  assert.ok(listed.indexOf('blocks') < listed.indexOf('schedule_history'));
  assert.ok(listed.indexOf('schedules') < listed.indexOf('preferences'));
  // the export and the delete reach every catalog table, listed or swept
  const doc = await call(ana, 'export_my_data');
  for (const t of catalog) assert.ok(t in doc.tables, `${t} is not exported`);
});

test('a swept table that references a listed table is deleted before it and does not block the delete', async () => {
  const d = await makeRlsDb();
  try {
    const who = await person(d, 9);
    await d.query('insert into preferences (user_id) values ($1)', [who]);
    const sid = await ownerSession(d, who, { workout: 'W' });
    await d.query('create table session_tags (user_id uuid not null, session_id bigint not null references sessions (id))');
    await d.query('insert into session_tags values ($1, $2)', [who, sid]);
    const res = await asUser(d, who, async (c) => (await c.query('select public.delete_my_account() as r')).rows[0]?.r);
    assert.equal(res.ok, true);
    assert.equal(res.deleted.session_tags, 1);
    assert.equal(res.deleted.sessions, 1);
  } finally {
    await d.close();
  }
});

test('the export holds the invite the person redeemed (name and date, never the hash) and delete removes it', async () => {
  const d = await makeRlsDb();
  try {
    const who = await person(d, 10);
    await d.query("insert into invites (code_hash, name, expires_at, used_at, used_by) values ($1, 'Mia Costa', '2999-01-01T00:00:00Z', '2026-01-02T00:00:00.000Z', $2)", ['a'.repeat(64), who]);
    await d.query("insert into invites (code_hash, name, expires_at) values ($1, 'Someone Else', '2999-01-01T00:00:00Z')", ['b'.repeat(64)]);
    const doc = await asUser(d, who, async (c) => (await c.query('select public.export_my_data() as r')).rows[0]?.r);
    assert.deepEqual(doc.tables.invites, [{ name: 'Mia Costa', used_at: '2026-01-02T00:00:00.000Z' }]);
    assert.ok(!JSON.stringify(doc).includes('Someone Else'));
    assert.ok(!JSON.stringify(doc).includes('a'.repeat(64)));
    const res = await asUser(d, who, async (c) => (await c.query('select public.delete_my_account() as r')).rows[0]?.r);
    assert.equal(res.deleted.invites, 1);
    assert.deepEqual((await d.query('select name from invites')).rows, [{ name: 'Someone Else' }]);
  } finally {
    await d.close();
  }
});

test('a refused auth delete leaves the data deleted and says auth_deleted: false; a retry finishes it', async () => {
  const d = await makeRlsDb();
  try {
    const who = await person(d, 8);
    await d.query('insert into preferences (user_id) values ($1)', [who]);
    await d.query("create function auth.refuse() returns trigger language plpgsql as $$ begin raise exception 'not allowed'; end $$");
    await d.query('create trigger refuse before delete on auth.users for each row execute function auth.refuse()');
    const first = await asUser(d, who, async (c) => (await c.query('select public.delete_my_account() as r')).rows[0]?.r);
    assert.equal(first.ok, true);
    assert.equal(first.auth_deleted, false);
    assert.equal(first.auth_error.message, 'not allowed', 'the real cause is returned');
    assert.equal(first.auth_error.sqlstate, 'P0001');
    assert.equal(Number((await d.query('select count(*) as n from allowed_users')).rows[0]?.n), 0, 'the data is gone');
    assert.equal(Number((await d.query('select count(*) as n from preferences')).rows[0]?.n), 0);
    assert.equal(Number((await d.query('select count(*) as n from auth.users where id = $1', [who])).rows[0]?.n), 1, 'the auth row is still there');
    await d.query('drop trigger refuse on auth.users');
    const again = await asUser(d, who, async (c) => (await c.query('select public.delete_my_account() as r')).rows[0]?.r);
    assert.deepEqual([again.ok, again.auth_deleted, again.auth_error], [true, true, undefined]);
    assert.equal(Number((await d.query('select count(*) as n from auth.users where id = $1', [who])).rows[0]?.n), 0);
  } finally {
    await d.close();
  }
});

test('deleting removes all of the caller rows and the auth user, and not a row of anyone else', async () => {
  const before = { sessions: await count('sessions', 'user_id = $1', [bia]), sets: await count('session_sets', 'user_id = $1', [bia]), blocks: await count('block_exercises') };
  const res = await call(ana, 'delete_my_account');
  assert.equal(res.ok, true);
  assert.equal(res.auth_deleted, true);
  assert.equal(res.deleted.session_sets, 1);
  assert.equal(res.deleted.sessions, 1);
  assert.equal(res.deleted.block_exercises, 1);
  assert.equal(res.deleted.allowed_users, 1);
  for (const t of CHOICE_TABLES) {
    assert.equal(res.deleted[t], 1, `${t} is deleted`);
    assert.equal(await count(t, 'user_id = $1', [bia]), 1, `${t}: the other person's row stays`);
  }
  for (const t of await userIdTables(db)) assert.equal(await count(t, 'user_id = $1', [ana]), 0, t);
  assert.equal(await count('allowed_users', 'user_id = $1', [ana]), 0);
  assert.equal(await count('auth.users', 'id = $1', [ana]), 0);
  assert.equal(await count('auth.identities', 'user_id = $1', [ana]), 0);
  assert.equal(await count('block_exercises'), before.blocks - 1, 'only her block exercise went');
  assert.equal(await count('sessions', 'user_id = $1', [bia]), before.sessions);
  assert.equal(await count('session_sets', 'user_id = $1', [bia]), before.sets);
  assert.equal(await count('allowed_users', 'user_id = $1', [bia]), 1);
  assert.equal(await count('auth.users', 'id = $1', [bia]), 1);
});

test('refused callers: anon, no subject; a removed person may delete; a second call is harmless', async () => {
  for (const fn of ['export_my_data', 'delete_my_account']) {
    await assert.rejects(
      asAnon(db, (c) => c.query(`select public.${fn}()`)),
      /permission denied for function/,
    );
    await assert.rejects(
      asNobody(db, (c) => c.query(`select public.${fn}()`)),
      /not signed in/,
    );
  }
  const gone = await person(db, 20, { removed: true });
  assert.equal((await call(gone, 'delete_my_account')).auth_deleted, true);
  assert.equal(await count('allowed_users', 'user_id = $1', [gone]), 0);
  assert.equal(uid(20), gone);
});

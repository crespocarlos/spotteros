// The access inventory over the migrated database, and a mutation check for each rule: the
// inventory must fail when a table forgets RLS, a policy is dropped or opened to anon, a grant is
// widened, or a function loses its search_path or its REVOKE.

import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { INSTANCE_DIR } from '../migration-files.ts';
import type { Row, ScratchDb } from '../testing/scratch.ts';
import { makeScratchDb } from '../testing/scratch.ts';
import { makeRlsDb } from './fixtures.ts';
import { instanceContract, inventoryProblems } from './inventory-lib.ts';

let db: ScratchDb;
test.before(async () => {
  db = await makeRlsDb();
});
test.after(() => db.close());

/** Apply `sql` inside a transaction, read the inventory, and roll the change back. */
async function withMutation(sql: string): Promise<string[]> {
  const ROLLBACK = new Error('rollback');
  let problems: string[] = [];
  await db.pglite
    .transaction(async (tx) => {
      await tx.exec(sql);
      const adapter = { query: async (s: string, p?: unknown[]) => ({ rows: (await tx.query(s, p)).rows as Row[], rowCount: null }) };
      problems = await inventoryProblems(adapter as unknown as ScratchDb);
      throw ROLLBACK;
    })
    .catch((e) => {
      if (e !== ROLLBACK) throw e;
    });
  return problems;
}

test('the migrated database has no problem: RLS everywhere, only the expected policies, grants and functions', async () => {
  assert.deepEqual(await inventoryProblems(db), []);
});

test('the tables are the ones this suite knows about, so a new table is noticed', async () => {
  const { rows } = await db.query(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' order by 1`);
  assert.deepEqual(
    rows.map((r) => r.relname),
    [
      '_migrations',
      'admin_actions',
      'allowed_users',
      'block_exercises',
      'blocks',
      'client_errors',
      'equipment_catalog',
      'exercise_exclusions',
      'exercise_feedback',
      'exercise_guidance',
      'invite_attempts',
      'invite_reservations',
      'invites',
      'preferences',
      'schedule_history',
      'schedule_swaps',
      'schedules',
      'session_notes',
      'session_sets',
      'sessions',
    ],
  );
});

const MUTATIONS: [label: string, sql: string, expected: RegExp][] = [
  ['a table without RLS', 'create table leaky (id int); alter table leaky disable row level security;', /leaky: row-level security is off/],
  [
    'a new table that inherits default grants (a migration that re-grants the defaults)',
    'alter default privileges in schema public grant all on tables to anon, authenticated; create table fresh (id int); alter table fresh enable row level security;',
    /anon can select fresh/,
  ],
  ['a dropped policy', 'drop policy sessions_select_own on sessions;', /missing policy sessions:SELECT/],
  ['an extra policy', 'create policy extra on blocks for select to authenticated using (true);', /unexpected policy blocks:SELECT/],
  ['a second permissive policy beside an expected one', 'create policy extra on sessions for select to authenticated using (true);', /unexpected policy sessions:SELECT \(2 policies, expected 1\)/],
  ['a policy for anon', 'create policy anon_read on sessions for select to anon using (true);', /anon_read.*not only authenticated|unexpected policy/],
  ['a policy for public', 'create policy pub on schedules for select using (true);', /pub on schedules is for roles/],
  ['a table grant to anon', 'grant select on sessions to anon;', /anon can select sessions|anon\/public holds SELECT on sessions/],
  ['a column grant to anon', 'grant select (email) on allowed_users to anon;', /anon can select allowed_users\.email|anon can select allowed_users/],
  ['a sequence grant to anon', 'grant usage on sequence sessions_id_seq to anon;', /anon can usage sequence/],
  ['a widened update grant for authenticated', 'grant update on sessions to authenticated;', /authenticated can update sessions\.workout/],
  ['a column grant for user_id', 'grant update (user_id) on sessions to authenticated;', /authenticated can update sessions\.user_id/],
  ['a delete grant for authenticated', 'grant delete on sessions to authenticated;', /authenticated can delete sessions|holds unexpected sessions:DELETE/],
  ['a missing select grant', 'revoke select on schedules from authenticated;', /authenticated lacks schedules:SELECT/],
  ['a table grant on a table with no policy', 'grant select on allowed_users to authenticated;', /holds unexpected allowed_users:SELECT/],
  ['a function without a fixed search_path', 'alter function public.is_enrolled() reset search_path;', /is_enrolled\(\): .*search_path/],
  ['a SECURITY DEFINER function with a search_path that is not empty', 'alter function public.is_enrolled() set search_path = public;', /SECURITY DEFINER without search_path = ''/],
  ['a function open to anon', 'grant execute on function public.enrollment() to anon;', /enrollment\(\): anon can EXECUTE/],
  ['the auth hook opened to anon', 'grant execute on function public.hook_before_user_created(jsonb) to anon;', /hook_before_user_created\(jsonb\): anon can EXECUTE/],
  ['the auth hook opened to authenticated', 'grant execute on function public.hook_before_user_created(jsonb) to authenticated;', /authenticated can EXECUTE unexpected hook_before_user_created/],
  [
    'the auth hook closed to supabase_auth_admin',
    'revoke execute on function public.hook_before_user_created(jsonb) from supabase_auth_admin;',
    /supabase_auth_admin cannot EXECUTE hook_before_user_created/,
  ],
  ['another function opened to supabase_auth_admin', 'grant execute on function public.enrollment() to supabase_auth_admin;', /supabase_auth_admin can EXECUTE unexpected enrollment/],
  ['reserve_invite closed to anon', 'revoke execute on function public.reserve_invite(text, text) from anon;', /anon cannot EXECUTE reserve_invite/],
  ['a function open to PUBLIC', 'grant execute on function public.save_profile(text, jsonb) to public;', /save_profile\(text, jsonb\): EXECUTE granted to PUBLIC/],
  ['a function with default privileges', "create function public.helper() returns int language sql set search_path = '' as 'select 1';", /helper\(\)/],
  [
    'a SECURITY DEFINER function nobody reset',
    "create function public.sneaky() returns int language sql security definer as 'select 1'; revoke all on function public.sneaky() from public, anon;",
    /sneaky\(\): SECURITY DEFINER without search_path|sneaky\(\): no fixed search_path/,
  ],
  ['an internal helper opened to authenticated', 'grant execute on function public.validate_profile(jsonb) to authenticated;', /authenticated can EXECUTE unexpected validate_profile/],
  ['a view without security_invoker', 'create view v as select * from sessions;', /v: a v in public without security_invoker/],
  ['create on schema public for authenticated', 'grant create on schema public to authenticated;', /authenticated can create objects in schema public/],
];

for (const [label, sql, expected] of MUTATIONS) {
  test(`mutation: ${label} fails the inventory`, async () => {
    const problems = await withMutation(sql);
    assert.ok(problems.length > 0, 'the inventory must report a problem');
    if (expected)
      assert.ok(
        problems.some((p) => expected.test(p)),
        `expected ${expected}, got ${JSON.stringify(problems)}`,
      );
  });
}

test('a new table with RLS and no grant is fine: the defaults stay revoked', async () => {
  assert.deepEqual(await withMutation('create table fresh (id int); alter table fresh enable row level security;'), []);
});

test('the mutation harness leaves the database untouched', async () => {
  await withMutation('drop policy sessions_select_own on sessions;');
  assert.deepEqual(await inventoryProblems(db), []);
});

/** The inventory of the template's migrations plus the deployment's in `instanceDir`, against EXPECTED plus `expectedPath`. */
async function instanceInventory(instanceDir: string, expectedPath?: string): Promise<string[]> {
  const own = await makeScratchDb({ auth: 'full', instanceDir });
  try {
    return await inventoryProblems(own, instanceContract(expectedPath).expected);
  } finally {
    await own.close();
  }
}

test("the deployment's own migrations (instance/migrations/) keep the inventory clean, with instance/rls-expected.json", async () => {
  assert.deepEqual(await instanceInventory(INSTANCE_DIR), []);
});

test('an instance table with a grant and a policy passes only when instance/rls-expected.json lists them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rls-own-'));
  writeFileSync(
    join(dir, '001_own_notes.sql'),
    `create table own_notes (id int primary key, user_id uuid not null default auth.uid(), body text);
     alter table own_notes enable row level security;
     grant select on own_notes to authenticated;
     create policy own_notes_select on own_notes for select to authenticated using (user_id = auth.uid());`,
  );
  const listed = join(dir, 'rls-expected.json');
  writeFileSync(listed, JSON.stringify({ policies: ['own_notes:SELECT'], tableGrants: ['own_notes:SELECT'], columns: { own_notes: { select: '*' } } }));
  assert.deepEqual(await instanceInventory(dir, listed), []);
  const missing = await instanceInventory(dir, join(dir, 'absent.json'));
  for (const problem of ['unexpected policy own_notes:SELECT', 'authenticated holds unexpected own_notes:SELECT', 'authenticated can select own_notes.body, expected the opposite'])
    assert.ok(missing.includes(problem), problem);
});

test('instance/rls-expected.json can only add: it may not widen a template table or function, or take another shape', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rls-bad-'));
  const CONTRACT = /the template's contract/;
  const cases: { name: string; json: unknown; error: RegExp }[] = [
    { name: 'unknown key', json: { tables: [] }, error: /unknown key tables/ },
    { name: 'columns of a template table', json: { columns: { sessions: { select: '*' } } }, error: CONTRACT },
    { name: 'a policy on a template table', json: { policies: ['sessions:SELECT'] }, error: CONTRACT },
    { name: 'a grant on a template table with no grant of its own', json: { tableGrants: ['allowed_users:SELECT'] }, error: CONTRACT },
    { name: 'a template function for authenticated', json: { authenticatedFunctions: ['enrollment()'] }, error: CONTRACT },
    { name: 'a template function for anon', json: { anonFunctions: ['reserve_invite(text, text)'] }, error: CONTRACT },
    { name: 'a template helper EXPECTED never lists', json: { authenticatedFunctions: ['normalise_email(text)'] }, error: CONTRACT },
    { name: 'an overload of a template function', json: { authenticatedFunctions: ['enrollment(text)'] }, error: CONTRACT },
    { name: 'rpcArgs for a template function', json: { rpcArgs: { save_profile: { mode: 'x' } } }, error: CONTRACT },
    { name: 'a list that is not a list', json: { policies: 'own:SELECT' }, error: /policies must be a list of strings/ },
    { name: 'a list of non-strings', json: { tableGrants: [1] }, error: /tableGrants must be a list of strings/ },
    { name: 'columns that are not objects', json: { columns: { own: ['x'] } }, error: /columns must be an object of objects/ },
    { name: 'rpcArgs that are not objects', json: { rpcArgs: { own_fn: [] } }, error: /rpcArgs must be an object of objects/ },
    { name: 'not an object', json: [], error: /not a JSON object/ },
  ];
  for (const [i, { name, json, error }] of cases.entries()) {
    const path = join(dir, `${i}.json`);
    writeFileSync(path, JSON.stringify(json));
    assert.throws(() => instanceContract(path), error, name);
  }
});

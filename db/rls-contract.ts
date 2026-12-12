/**
 * The access inventory: reads the catalogs (pg_class, pg_policies, pg_proc, has_*_privilege,
 * information_schema) and returns a list of problems, so a migration that forgets RLS on a table,
 * leaves a function open to anon, or widens a grant fails a test without anyone listing it.
 *
 * `EXPECTED` is the contract the migrations in db/migrations/ implement. Changing it is a
 * deliberate act: the diff of this file is the diff of what the Data API can do. A deployment's own
 * migrations add theirs in instance/rls-expected.json (`instanceContract`), never here.
 *
 * Not under db/tests/: scripts/smoke.ts (the live check) reads the contract too. `inventoryProblems` runs only in
 * tests (db/tests/inventory.test.ts) over a scratch database.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isRecord } from '../lib/util/record.ts';
import { createdFunctions, createdTables, DEFAULT_DIR } from './migration-files.ts';
import type { Row, ScratchDb } from './testing/scratch.ts';

export interface Expected {
  policies: string[];
  columns: Record<string, Record<string, '*' | string[]>>;
  tableGrants: string[];
  authenticatedFunctions: string[];
  anonFunctions: string[];
  authAdminFunctions: string[];
}

/** A deployment's additions for the tables and functions of its own migrations (docs/runbooks/migrations.md). Optional; the template never ships it. */
const INSTANCE_EXPECTED = join(import.meta.dirname, '..', 'instance', 'rls-expected.json');

const EXPECTED: Expected = {
  // every policy that may exist: "table:command", all for the role `authenticated` and no other
  policies: [
    'exercise_exclusions:SELECT',
    'exercise_feedback:SELECT',
    'exercise_guidance:SELECT',
    'preferences:SELECT',
    'schedule_swaps:SELECT',
    'schedules:SELECT',
    'session_sets:INSERT',
    'session_sets:SELECT',
    'sessions:INSERT',
    'sessions:SELECT',
    'sessions:UPDATE',
  ],
  // table -> column-level privileges `authenticated` holds (has_column_privilege, so a table-level
  // grant counts for every column). Everything not listed is none.
  columns: {
    exercise_exclusions: { select: '*' },
    exercise_feedback: { select: '*' },
    exercise_guidance: { select: '*' },
    schedule_swaps: { select: '*' },
    sessions: { select: '*', insert: '*', update: ['effort'] },
    session_sets: { select: '*', insert: '*' },
    schedules: { select: '*' },
    preferences: { select: '*' },
  },
  // table-level grants for `authenticated` (information_schema.role_table_grants)
  tableGrants: [
    'exercise_exclusions:SELECT',
    'exercise_feedback:SELECT',
    'exercise_guidance:SELECT',
    'preferences:SELECT',
    'schedule_swaps:SELECT',
    'schedules:SELECT',
    'session_sets:INSERT',
    'session_sets:SELECT',
    'sessions:INSERT',
    'sessions:SELECT',
  ],
  // functions in public that `authenticated` may EXECUTE
  authenticatedFunctions: [
    'accept_terms(text)',
    'admin_activity()',
    'admin_create_invite(text, integer)',
    'admin_errors(integer)',
    'admin_invites()',
    'admin_people()',
    'admin_remove_person(uuid, boolean)',
    'admin_revoke_invite(bigint)',
    'block_request_status()',
    'delete_my_account()',
    'enrollment()',
    'exclude_exercise(text)',
    'export_my_data()',
    'import_sessions(jsonb)',
    'include_exercise(text)',
    'is_admin()',
    'is_enrolled()',
    'last_sets(text[])',
    'log_session(jsonb)',
    'rate_exercise(text, integer, jsonb, text)',
    'redeem_invite(text)',
    'remove_imported_sessions(text)',
    'report_error(jsonb)',
    'request_new_block(text)',
    'reserve_invite(text, text)',
    'save_profile(text, jsonb)',
    'set_timezone(text)',
    'set_weight_unit(text)',
    'swap_exercise(bigint, integer, integer, text)',
    'unswap_exercise(bigint, integer, integer)',
  ],
  // functions in public that `anon` may EXECUTE. Only reserve_invite: it runs on the sign-in screen,
  // before the person has an account, so the Before User Created hook can let the address in.
  anonFunctions: ['reserve_invite(text, text)'],
  // functions in public that `supabase_auth_admin` (the role Supabase Auth runs its hooks as) may EXECUTE
  authAdminFunctions: ['hook_before_user_created(jsonb)'],
};

type ListKey = Exclude<keyof Expected, 'columns'>;
const LIST_KEYS: readonly ListKey[] = ['policies', 'tableGrants', 'authenticatedFunctions', 'anonFunctions', 'authAdminFunctions'];
const FUNCTION_KEYS: readonly ListKey[] = ['authenticatedFunctions', 'anonFunctions', 'authAdminFunctions'];

/** A deployment's contract: EXPECTED plus its own entries, and the smoke-test arguments of its own functions. */
interface InstanceContract {
  expected: Expected;
  rpcArgs: Record<string, Record<string, unknown>>;
}

/**
 * EXPECTED plus the entries of the JSON file at `path` (the keys of EXPECTED, each optional, and `rpcArgs`: the
 * argument names and values scripts/smoke.ts sends each function of yours), when it exists. It can only add: a
 * policy, grant or columns entry on a template table, or a function the template already lists, is refused, as are
 * an unknown key and a value of the wrong shape.
 */
function instanceContract(path: string = INSTANCE_EXPECTED): InstanceContract {
  if (!existsSync(path)) return { expected: EXPECTED, rpcArgs: {} };
  const extra: unknown = JSON.parse(readFileSync(path, 'utf8'));
  const refuse = (why: string): never => {
    throw new Error(`${path}: ${why}`);
  };
  if (!isRecord(extra)) return refuse('not a JSON object');
  const unknown = Object.keys(extra).filter((k) => !Object.hasOwn(EXPECTED, k) && k !== 'rpcArgs');
  if (unknown.length > 0) refuse(`unknown key ${unknown.join(', ')}; allowed: ${[...Object.keys(EXPECTED), 'rpcArgs'].join(', ')}`);
  const lists = Object.fromEntries(
    LIST_KEYS.map((k) => {
      const v = extra[k] ?? [];
      if (!Array.isArray(v) || !v.every((s) => typeof s === 'string')) refuse(`${k} must be a list of strings`);
      return [k, v as string[]];
    }),
  ) as Record<ListKey, string[]>;
  const columns = extra.columns ?? {};
  if (!isRecord(columns) || !Object.values(columns).every(isRecord)) refuse('columns must be an object of objects');
  const rpcArgs = extra.rpcArgs ?? {};
  if (!isRecord(rpcArgs) || !Object.values(rpcArgs).every(isRecord)) refuse('rpcArgs must be an object of objects');

  const templateTables = new Set([...createdTables([DEFAULT_DIR]), ...Object.keys(EXPECTED.columns), ...[...EXPECTED.policies, ...EXPECTED.tableGrants].map((e) => e.split(':')[0])]);
  // By name, so an overload of a template function (enrollment(text)) is refused too.
  const fnName = (sig: string): string => sig.split('(')[0]?.trim() ?? sig;
  const templateFunctions = new Set([...createdFunctions([DEFAULT_DIR]), ...FUNCTION_KEYS.flatMap((k) => EXPECTED[k].map(fnName))]);
  const widened = [
    ...Object.keys(columns).filter((t) => templateTables.has(t)),
    ...[...lists.policies, ...lists.tableGrants].filter((e) => templateTables.has(e.split(':')[0] ?? '')),
    ...FUNCTION_KEYS.flatMap((k) => lists[k]).filter((f) => templateFunctions.has(fnName(f))),
    ...Object.keys(rpcArgs).filter((f) => templateFunctions.has(f)),
  ];
  if (widened.length > 0) refuse(`${widened.join(', ')}: a template table or function is the template's contract; list only your own`);
  return {
    expected: {
      ...(Object.fromEntries(LIST_KEYS.map((k) => [k, [...EXPECTED[k], ...lists[k]]])) as Record<ListKey, string[]>),
      columns: { ...EXPECTED.columns, ...(columns as Expected['columns']) },
    },
    rpcArgs: rpcArgs as InstanceContract['rpcArgs'],
  };
}

const sig = (r: Row): string => `${r.name}(${r.args})`;

async function inventoryProblems(db: ScratchDb, expected: Expected = EXPECTED): Promise<string[]> {
  const problems: string[] = [];
  const q = async (sql: string, params?: unknown[]): Promise<Row[]> => (await db.query(sql, params)).rows;

  const q1 = async (sql: string, params?: unknown[]): Promise<Row> => {
    const [row] = await q(sql, params);
    if (!row) throw new Error(`no row: ${sql}`);
    return row;
  };

  // --- tables: RLS on, every one ---
  const tables = await q(
    `select c.relname, c.relrowsecurity, c.relkind from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm', 'f') order by 1`,
  );
  for (const t of tables) {
    if (t.relkind === 'v' || t.relkind === 'm' || t.relkind === 'f') {
      // A view runs with its owner's rights unless it says otherwise: not allowed without security_invoker.
      const opts = (await q("select reloptions from pg_class where relname = $1 and relnamespace = 'public'::regnamespace", [t.relname]))[0]?.reloptions ?? [];
      if (!(t.relkind === 'v' && opts.includes('security_invoker=true'))) problems.push(`${t.relname}: a ${t.relkind} in public without security_invoker`);
      continue;
    }
    if (!t.relrowsecurity) problems.push(`${t.relname}: row-level security is off`);
  }
  const tableNames = tables.filter((t) => t.relkind === 'r' || t.relkind === 'p').map((t) => t.relname);

  // --- policies ---
  const policies = await q("select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public'");
  for (const p of policies) {
    if (!(p.roles.length === 1 && p.roles[0] === 'authenticated')) {
      problems.push(`policy ${p.policyname} on ${p.tablename} is for roles {${p.roles}}, not only authenticated`);
    }
  }
  // Counted per table:command, so a second policy beside an expected one (policies of one command OR together) is caught.
  const count = (keys: string[]): Map<string, number> => keys.reduce((m, k) => m.set(k, (m.get(k) ?? 0) + 1), new Map<string, number>());
  const have = count(policies.map((p) => `${p.tablename}:${p.cmd}`));
  const want = count(expected.policies);
  for (const [key, n] of want) if ((have.get(key) ?? 0) < n) problems.push(`missing policy ${key}`);
  for (const [key, n] of have) if (n > (want.get(key) ?? 0)) problems.push(`unexpected policy ${key}${want.has(key) ? ` (${n} policies, expected ${want.get(key)})` : ''}`);

  // --- anon: nothing ---
  for (const g of await q(`select table_name, privilege_type from information_schema.role_table_grants where grantee in ('anon', 'PUBLIC') and table_schema = 'public'`)) {
    problems.push(`anon/public holds ${g.privilege_type} on ${g.table_name}`);
  }
  for (const t of tableNames) {
    for (const priv of ['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) {
      const { ok } = await q1("select has_table_privilege('anon', $1, $2) as ok", [`public.${t}`, priv]);
      if (ok) problems.push(`anon can ${priv} ${t}`);
    }
    for (const col of await q('select attname from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped', [`public.${t}`])) {
      for (const priv of ['select', 'insert', 'update', 'references']) {
        const { ok } = await q1("select has_column_privilege('anon', $1, $2, $3) as ok", [`public.${t}`, col.attname, priv]);
        if (ok) problems.push(`anon can ${priv} ${t}.${col.attname}`);
      }
    }
  }
  const sequences = await q(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'S'`);
  for (const s of sequences) {
    for (const role of ['anon', 'authenticated']) {
      for (const priv of ['usage', 'select', 'update']) {
        const { ok } = await q1('select has_sequence_privilege($1, $2, $3) as ok', [role, `public.${s.relname}`, priv]);
        if (ok) problems.push(`${role} can ${priv} sequence ${s.relname}`);
      }
    }
  }
  for (const role of ['anon', 'authenticated']) {
    const { ok } = await q1("select has_schema_privilege($1, 'public', 'create') as ok", [role]);
    if (ok) problems.push(`${role} can create objects in schema public`);
  }

  // --- authenticated: exactly the contract ---
  const tg = (await q(`select table_name, privilege_type from information_schema.role_table_grants where grantee = 'authenticated' and table_schema = 'public'`))
    .map((g) => `${g.table_name}:${g.privilege_type}`)
    .sort();
  for (const want of expected.tableGrants) if (!tg.includes(want)) problems.push(`authenticated lacks ${want}`);
  for (const got of tg) if (!expected.tableGrants.includes(got)) problems.push(`authenticated holds unexpected ${got}`);
  for (const t of tableNames) {
    const want = expected.columns[t] ?? {};
    const cols = (await q('select attname from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum', [`public.${t}`])).map((c) => c.attname);
    for (const priv of ['select', 'insert', 'update', 'references']) {
      const allowed = want[priv] === '*' ? cols : (want[priv] ?? []);
      for (const col of cols) {
        const { ok } = await q1("select has_column_privilege('authenticated', $1, $2, $3) as ok", [`public.${t}`, col, priv]);
        if (ok !== allowed.includes(col)) problems.push(`authenticated ${ok ? 'can' : 'cannot'} ${priv} ${t}.${col}, expected the opposite`);
      }
    }
    for (const priv of ['delete', 'truncate', 'trigger']) {
      const { ok } = await q1("select has_table_privilege('authenticated', $1, $2) as ok", [`public.${t}`, priv]);
      if (ok) problems.push(`authenticated can ${priv} ${t}`);
    }
  }

  // --- functions ---
  const fns = await q(
    `select p.oid, p.proname as name, oidvectortypes(p.proargtypes) as args, p.prosecdef, p.proconfig, p.proacl,
            p.prorettype = 'trigger'::regtype as is_trigger
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' order by 2, 3`,
  );
  const callable = [];
  const anonCallable: string[] = [];
  const authAdminCallable: string[] = [];
  for (const f of fns) {
    const s = sig(f);
    const cfg = (f.proconfig ?? []).join(' ');
    if (!/search_path=("")?(,|$| )/.test(cfg) && !/search_path=""/.test(cfg) && !/search_path=\S/.test(cfg)) {
      problems.push(`${s}: no fixed search_path${f.prosecdef ? ' (SECURITY DEFINER)' : ''}`);
    }
    if (f.prosecdef && !/search_path=""/.test(cfg)) problems.push(`${s}: SECURITY DEFINER without search_path = ''`);
    // PUBLIC (grantee 0) must not hold EXECUTE, and a NULL ACL means the default, which is PUBLIC.
    if (f.proacl === null) problems.push(`${s}: default privileges (EXECUTE for PUBLIC)`);
    const { pub } = await q1(
      "select exists (select 1 from aclexplode(coalesce(proacl, acldefault('f', proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE') as pub from pg_proc where oid = $1",
      [f.oid],
    );
    if (pub) problems.push(`${s}: EXECUTE granted to PUBLIC`);
    const { anon } = await q1("select has_function_privilege('anon', $1, 'execute') as anon", [f.oid]);
    if (anon) anonCallable.push(s);
    if (anon && !expected.anonFunctions.includes(s)) problems.push(`${s}: anon can EXECUTE`);
    const { hook } = await q1("select has_function_privilege('supabase_auth_admin', $1, 'execute') as hook", [f.oid]);
    if (hook) authAdminCallable.push(s);
    const { auth } = await q1("select has_function_privilege('authenticated', $1, 'execute') as auth", [f.oid]);
    if (auth) callable.push(s);
  }
  const anonNames = expected.anonFunctions.map((f) => f.slice(0, f.indexOf('(')));
  for (const r of await q(`select routine_name, grantee from information_schema.routine_privileges where routine_schema = 'public' and grantee in ('anon', 'PUBLIC')`)) {
    if (r.grantee === 'anon' && anonNames.includes(r.routine_name)) continue;
    problems.push(`${r.routine_name}: routine_privileges lists ${r.grantee}`);
  }
  for (const want of expected.anonFunctions) if (!anonCallable.includes(want)) problems.push(`anon cannot EXECUTE ${want}`);
  for (const want of expected.authAdminFunctions) if (!authAdminCallable.includes(want)) problems.push(`supabase_auth_admin cannot EXECUTE ${want}`);
  for (const got of authAdminCallable) if (!expected.authAdminFunctions.includes(got)) problems.push(`supabase_auth_admin can EXECUTE unexpected ${got}`);
  for (const want of expected.authenticatedFunctions) if (!callable.includes(want)) problems.push(`authenticated cannot EXECUTE ${want}`);
  for (const got of callable) if (!expected.authenticatedFunctions.includes(got)) problems.push(`authenticated can EXECUTE unexpected ${got}`);

  return problems;
}

export { EXPECTED, instanceContract, inventoryProblems };

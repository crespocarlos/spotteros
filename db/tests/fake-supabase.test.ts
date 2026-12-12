// The e2e fake Supabase (e2e/support/fakeSupabase.ts) against the migrated database, so the browser tests and
// `npm run demo` cannot keep passing on a function, argument, column or enrollment state the real Data API no longer has.
// It checks names and shapes only, never the fake's own logic (the refusals it imitates, what it stores).

import assert from 'node:assert/strict';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { FAKE_RPCS, FAKE_TABLES, FakeSupabase } from '../../e2e/support/fakeSupabase.ts';
import type { PersonaName } from '../../e2e/support/fixtures.ts';
import { addAuthUser, asUser } from '../testing/auth-stub.ts';
import type { ScratchDb, TestQueryable } from '../testing/scratch.ts';
import { makeRlsDb, uid } from './fixtures.ts';

const FAKE_HOST = 'https://e2e.supabase.test';
const STAMP = "to_char(now() at time zone 'utc', 'YYYY-MM-DD HH24:MI:SS')";
/** The input modes of pg_proc.proargmodes: in, inout, variadic. */
const INPUT_MODES = new Set(['i', 'b', 'v']);

let db: ScratchDb;
test.before(async () => {
  db = await makeRlsDb();
});
test.after(() => db.close());

/** What the fake answers to one request, parsed. */
const fakeAnswer = (fake: FakeSupabase, method: string, path: string): unknown => JSON.parse(fake.respond(method, new URL(path, FAKE_HOST), null).body);

/** An enrolled, signed-in person named like the fake's ("Sam"); returns the id. */
async function sam(d: TestQueryable, n: number): Promise<string> {
  const id = uid(n);
  await addAuthUser(d, { id, email: `sam${n}@example.test` });
  await d.query('insert into allowed_users (name, email, user_id) values ($1, $2, $3)', ['Sam', `sam${n}@example.test`, id]);
  return id;
}

/** A complete profile against the current equipment catalog. */
async function completeProfile(d: TestQueryable, id: string, extra: string, extraValues: unknown[] = []): Promise<void> {
  await d.query(
    `insert into preferences (user_id, experience, goal, days_min, days_max, session_minutes, equipment_json, equipment_catalog_size, onboarding_complete${extra ? `, ${extra}` : ''})
     select $1, 'intermediate', 'strength', 4, 4, 60, jsonb_build_array(min(key))::text, count(*)::int, 1${extraValues.map((_, i) => `, $${i + 2}`).join('')} from equipment_catalog`,
    [id, ...extraValues],
  );
}

/** Each enrollment state a persona of the fake answers, and the rows that give the same state in the real database. */
const ENROLLMENT_CASES: { persona: PersonaName; seed: (d: TestQueryable, n: number) => Promise<string> }[] = [
  {
    persona: 'active',
    seed: async (d, n) => {
      const id = await sam(d, n);
      await completeProfile(d, id, '');
      await d.query("insert into schedules (user_id, content, updated_at) values ($1, '{}', 'now')", [id]);
      return id;
    },
  },
  {
    persona: 'holding',
    seed: async (d, n) => {
      const id = await sam(d, n);
      await completeProfile(d, id, 'submitted_at', [(await d.query(`select ${STAMP} as s`)).rows[0]?.s]);
      return id;
    },
  },
  { persona: 'needs-preferences', seed: sam },
  {
    persona: 'unenrolled',
    seed: async (d, n) => {
      const id = uid(n);
      await addAuthUser(d, { id, email: `stranger${n}@example.test` });
      return id;
    },
  },
];

// The fake answers 404 unless a call sends exactly the listed keys, so a listed argument must be a required parameter
// and every required parameter must be listed. A function that gains a default the app omits needs a richer list.
test('every function the fake answers exists, is callable by a signed-in person and requires exactly the arguments the fake lists', async () => {
  const { rows } = await db.query(
    `select p.proname, p.pronargs, p.pronargdefaults, coalesce(p.proargnames, '{}') as names, coalesce(p.proargmodes::text[], '{}') as modes,
            has_function_privilege('authenticated', p.oid, 'execute') as callable
       from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`,
    [Object.keys(FAKE_RPCS)],
  );
  const problems = Object.entries(FAKE_RPCS).flatMap(([name, sent]: [string, readonly string[]]): string[] => {
    const overloads = rows.filter((r) => r.proname === name);
    if (overloads.length === 0) return [`${name}: no such function in the migrated database`];
    const fits = overloads.some((r) => {
      const inputs = (r.names as string[]).filter((_, i) => r.modes.length === 0 || INPUT_MODES.has(r.modes[i])).slice(0, r.pronargs);
      const required = inputs.slice(0, r.pronargs - r.pronargdefaults);
      return r.callable && required.length === sent.length && required.every((a) => sent.includes(a));
    });
    if (fits) return [];
    const real = overloads.map((r) => `${name}(${(r.names as string[]).join(', ')})${r.callable ? '' : ' not callable by authenticated'}`).join(' | ');
    return [`${name}: the fake lists (${sent.join(', ')}), the database has ${real}`];
  });
  assert.deepEqual(problems, []);
});

test('every table the fake serves exists with every column the fake returns', async () => {
  const fake = new FakeSupabase('app.test', 'active');
  // The active persona has no swap or exclusion: one row each, in the shape the fake stores.
  const blockId = fake.world.schedule?.block_id ?? 0;
  fake.world.swaps.push({ block_id: blockId, day_index: 0, slot_index: 0, from_exercise_id: 'a', to_exercise_id: 'b', created_at: 'now', ended_at: null });
  fake.world.exclusions.push({ exercise_id: 'a', exercise_name: 'A', reason: 'asked', created_at: 'now' });
  const { rows } = await db.query(`select table_name, column_name from information_schema.columns where table_schema = 'public' and table_name = any($1)`, [FAKE_TABLES]);
  const problems = FAKE_TABLES.flatMap((table): string[] => {
    const columns = new Set(rows.filter((r) => r.table_name === table).map((r) => r.column_name));
    if (columns.size === 0) return [`${table}: no such table in the migrated database`];
    const served = fakeAnswer(fake, 'GET', `/rest/v1/${table}?block_id=eq.${blockId}`) as Record<string, unknown>[];
    if (served.length === 0) return [`${table}: the fake served no row to compare`];
    const keys = new Set(served.flatMap((row) => Object.keys(row)));
    return [...keys].filter((k) => !columns.has(k)).map((k) => `${table}.${k}: the fake returns it, the table has no such column`);
  });
  assert.deepEqual(problems, []);
});

test('enrollment() answers what the fake answers for each persona state', async () => {
  const mismatches: string[] = [];
  for (const [i, { persona, seed }] of ENROLLMENT_CASES.entries()) {
    const id = await seed(db, 100 + i);
    const real = (await asUser(db, id, (c) => c.query('select public.enrollment() as r'))).rows[0]?.r;
    const fake = fakeAnswer(new FakeSupabase('app.test', persona), 'POST', '/rest/v1/rpc/enrollment');
    if (!isDeepStrictEqual(real, fake)) mismatches.push(`${persona}: the database answers ${JSON.stringify(real)}, the fake ${JSON.stringify(fake)}`);
  }
  assert.deepEqual(mismatches, []);
});

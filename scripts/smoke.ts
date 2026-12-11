#!/usr/bin/env node
/**
 * The post-deploy check of the live Supabase project, with nothing but its public URL and anon key:
 *
 *   VITE_SUPABASE_URL=https://<ref>.supabase.co VITE_SUPABASE_ANON_KEY=<anon key> node scripts/smoke.ts
 *
 *   1. the Data API refuses `anon` for every table of the schema (GET /rest/v1/<table>): 401 or 403 (or a body
 *      with code 42501) is a refusal, a 200 means a grant or a policy leaked (even an empty list: anon must hold
 *      nothing). A 404 (PGRST205) is a pass only for a table no role is meant to reach (`_migrations`, ...); a
 *      table of the contract that is missing from the schema cache FAILS;
 *   2. it refuses `anon` for `enrollment` and every other function a signed-in person may call
 *      (POST /rest/v1/rpc/<name> with a body that names the REAL parameters, `RPC_ARGS`, because PostgREST finds
 *      a function by its argument names): the same answers. A 404 (PGRST202, "no function matches") is NOT a
 *      pass: it would also be the answer for a leaked grant called with the wrong arguments;
 *   3. the JWKS (/auth/v1/.well-known/jwks.json) lists at least one key (Supabase signs sessions with an
 *      asymmetric key; an empty list means the project still uses the legacy secret and the API checks differ).
 *
 * It reads (a GET and a POST that must be refused) and writes nothing. It refuses to run without both variables
 * and never loads an env file (`.env.local` or `.env.production`: name the project on purpose). It never prints the
 * key. `runSmoke` takes an injectable `fetch`, which is how the tests run it without a network.
 * Docs: docs/runbooks/smoke.md.
 */
import { createdTables, DEFAULT_DIR, INSTANCE_DIR } from '../db/migration-files.ts';
import { type Expected, instanceContract } from '../db/tests/inventory-lib.ts';

/** Answers that mean "refused": not allowed. PostgREST also words it as code 42501 in the body. */
const REFUSED = new Set([401, 403]);
const refusedAnswer = (a: { status: number; body: string }): boolean => REFUSED.has(a.status) || /"code"\s*:\s*"42501"/.test(a.body);
const TIMEOUT_MS = 15_000;

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

/** The tables created by the migrations (`create table [public.]name`), the template's and the deployment's own, plus the runner's own `_migrations`, sorted. */
export function tablesFromMigrations(dirs: readonly string[] = [DEFAULT_DIR, INSTANCE_DIR]): string[] {
  return [...new Set(['_migrations', ...createdTables(dirs)])].sort();
}

/**
 * The names of the functions a signed-in person may call, less the ones anon may call too
 * (`anonFunctions`: reserve_invite, which runs before sign-up), the deployment's own (instance/rls-expected.json)
 * included. Anon must be refused on all of these.
 */
export const callableFunctions = (expected: Pick<Expected, 'authenticatedFunctions' | 'anonFunctions'> = instanceContract().expected): string[] =>
  expected.authenticatedFunctions.filter((sig) => !expected.anonFunctions.includes(sig)).map((sig) => sig.slice(0, sig.indexOf('(')));

/**
 * The JSON body that sends each function the argument NAMES it really has (PostgREST resolves `/rpc/<name>` by
 * them; `{}` matches only functions without arguments). `smoke.test.ts` compares the keys with `pg_proc.proargnames`
 * of the migrated catalog for every function of `EXPECTED.authenticatedFunctions`, so this cannot drift.
 */
export const RPC_ARGS: Record<string, Record<string, unknown>> = {
  accept_terms: { version: '2000-01' },
  admin_activity: {},
  admin_create_invite: { invitee: 'smoke', days: 1 },
  admin_errors: { days: 1 },
  admin_invites: {},
  admin_people: {},
  admin_remove_person: { person: '00000000-0000-0000-0000-000000000000', dry_run: true },
  admin_revoke_invite: { invite_id: 0 },
  block_request_status: {},
  delete_my_account: {},
  enrollment: {},
  exclude_exercise: { exercise_id: 'smoke' },
  export_my_data: {},
  import_sessions: { payload: {} },
  include_exercise: { exercise_id: 'smoke' },
  is_admin: {},
  is_enrolled: {},
  last_sets: { keys: ['smoke'] },
  log_session: { payload: {} },
  rate_exercise: { exercise_id: 'smoke', rating: 0, reasons: [], note: null },
  redeem_invite: { code: 'smoke' },
  // 'smoke' is not a source: answered `invalid`, nothing is removed.
  remove_imported_sessions: { source: 'smoke' },
  report_error: { payload: {} },
  // 'smoke' is not a reason: answered `invalid` (or refused before it), nothing is written.
  request_new_block: { reason: 'smoke' },
  save_profile: { mode: 'smoke', profile: {} },
  set_timezone: { tz: 'UTC' },
  set_weight_unit: { unit: 'kg' },
  swap_exercise: { block_id: 0, day_index: 0, slot_index: 0, exercise_id: 'smoke' },
  unswap_exercise: { block_id: 0, day_index: 0, slot_index: 0 },
};

/** The project address as `https://host` with no path, or an error: smoke never talks plain http except to localhost. */
export function projectUrl(raw: string): string {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    throw new Error('VITE_SUPABASE_URL is not a URL');
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) throw new Error('VITE_SUPABASE_URL must be an https address');
  return `${u.protocol}//${u.host}`;
}

export interface SmokeOptions {
  url: string;
  anonKey: string;
  fetch?: Fetch;
  tables?: string[];
  functions?: string[];
  /** Tables that must be in the schema cache (the contract); a 404 on one of them fails. Default: the tables of `EXPECTED.columns` and of the `columns` of instance/rls-expected.json. */
  mustExist?: string[];
  args?: Record<string, Record<string, unknown>>;
}

async function call(f: Fetch, url: string, key: string, init: RequestInit = {}): Promise<{ status: number; body: string } | { error: string }> {
  try {
    const res = await f(url, { ...init, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: res.status, body: (await res.text()).slice(0, 2000) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

/** Run every check; never throws. A check that could not get an answer FAILS (an outage is not a pass). */
export async function runSmoke({
  url,
  anonKey,
  fetch: f = fetch,
  tables = tablesFromMigrations(),
  functions = callableFunctions(),
  mustExist = Object.keys(instanceContract().expected.columns),
  args = { ...RPC_ARGS, ...instanceContract().rpcArgs },
}: SmokeOptions): Promise<Check[]> {
  const base = projectUrl(url);
  const checks: Check[] = [];
  const refused = (name: string, answer: Awaited<ReturnType<typeof call>>, notFound: string | null): void => {
    if ('error' in answer) checks.push({ name, ok: false, detail: `no answer: ${answer.error}` });
    else if (refusedAnswer(answer)) checks.push({ name, ok: true, detail: `refused (${answer.status})` });
    else if (answer.status === 404 && notFound === null) checks.push({ name, ok: true, detail: 'refused (404: not exposed by the Data API)' });
    else if (answer.status === 404 && notFound !== null) checks.push({ name, ok: false, detail: notFound });
    else checks.push({ name, ok: false, detail: `anon got HTTP ${answer.status}: this must be refused` });
  };
  for (const table of tables) {
    const missing = mustExist.includes(table) ? `${table} is missing from the schema cache (HTTP 404): reload the schema or check the migrations; a table that is not there proves nothing` : null;
    refused(`anon cannot read ${table}`, await call(f, `${base}/rest/v1/${encodeURIComponent(table)}?select=*&limit=1`, anonKey), missing);
  }
  for (const name of functions) {
    const where = Object.hasOwn(RPC_ARGS, name) ? 'RPC_ARGS in scripts/smoke.ts' : '"rpcArgs" in instance/rls-expected.json';
    const missing = `no function ${name} matched the arguments (HTTP 404, PGRST202): 404 is not a refusal here; fix ${where} or the function is gone`;
    refused(`anon cannot call ${name}()`, await call(f, `${base}/rest/v1/rpc/${encodeURIComponent(name)}`, anonKey, { method: 'POST', body: JSON.stringify(args[name] ?? {}) }), missing);
  }

  const jwks = await call(f, `${base}/auth/v1/.well-known/jwks.json`, anonKey);
  if ('error' in jwks) checks.push({ name: 'the JWKS has a key', ok: false, detail: `no answer: ${jwks.error}` });
  else if (jwks.status !== 200) checks.push({ name: 'the JWKS has a key', ok: false, detail: `HTTP ${jwks.status}` });
  else {
    let keys = 0;
    try {
      const parsed = JSON.parse(jwks.body) as { keys?: unknown };
      keys = Array.isArray(parsed.keys) ? parsed.keys.length : 0;
    } catch {
      /* not JSON: zero keys, reported below */
    }
    checks.push({ name: 'the JWKS has a key', ok: keys > 0, detail: keys > 0 ? `${keys} key${keys === 1 ? '' : 's'}` : 'the list is empty or not JSON' });
  }
  return checks;
}

async function main(): Promise<void> {
  const { VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: anonKey } = process.env;
  if (!url || !anonKey) {
    console.error('smoke needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in the environment (it reads no env file).');
    process.exit(2);
  }
  let base: string;
  try {
    base = projectUrl(url);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  console.log(`smoke: ${new URL(base).host}`);
  const checks = await runSmoke({ url, anonKey });
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
  const failed = checks.filter((c) => !c.ok);
  console.log(`${checks.length - failed.length} of ${checks.length} checks passed`);
  if (failed.length > 0) process.exit(1);
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(`error: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

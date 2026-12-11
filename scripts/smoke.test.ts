// smoke.ts with an injected fetch: no network, no real project.
process.env.SPOTTER_NO_DOTENV = '1';

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import test from 'node:test';
import { INSTANCE_DIR } from '../db/migration-files.ts';
import { makeScratchDb, ROOT } from '../db/testing/scratch.ts';
import { EXPECTED, instanceContract } from '../db/tests/inventory-lib.ts';
import { callableFunctions, type Fetch, projectUrl, RPC_ARGS, runSmoke, tablesFromMigrations } from './smoke.ts';

const URL_ = 'https://abcdefgh.supabase.co';
const KEY = 'anon-key-not-a-secret-but-never-printed';

interface Seen {
  url: string;
  method: string;
  headers: Record<string, string>;
}
/** A fetch that answers by path: `answer(path)` returns [status, body]. Records every request. */
const fake = (answer: (path: string) => [number, string]): { fetch: Fetch; seen: Seen[] } => {
  const seen: Seen[] = [];
  return {
    seen,
    fetch: async (input, init) => {
      const u = new URL(input);
      seen.push({ url: input, method: init?.method ?? 'GET', headers: { ...(init?.headers as Record<string, string>) } });
      const [status, body] = answer(u.pathname);
      return new Response(body, { status });
    },
  };
};
const goodAnswer = (path: string): [number, string] =>
  path.endsWith('jwks.json') ? [200, JSON.stringify({ keys: [{ kty: 'EC', kid: 'k1' }] })] : [401, '{"code":"42501","message":"permission denied"}'];

test('the table list is the migrated schema: it equals the catalog of a database built from the migrations and covers every table of the inventory contract', async () => {
  // The live check reads the deployment's own tables too, so this catalog includes them.
  const db = await makeScratchDb({ instanceDir: INSTANCE_DIR });
  try {
    const catalog = (await db.query("select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")).rows.map((r) => String(r.table_name));
    assert.deepEqual(tablesFromMigrations(), catalog);
    for (const t of Object.keys(EXPECTED.columns)) assert.ok(catalog.includes(t), `${t} is in the contract`);
  } finally {
    await db.close();
  }
});

test('every check passes when anon is refused everywhere and the JWKS has a key; every request carries the anon key as apikey and bearer', async () => {
  const { fetch, seen } = fake(goodAnswer);
  const checks = await runSmoke({ url: URL_, anonKey: KEY, fetch });
  assert.ok(
    checks.every((c) => c.ok),
    JSON.stringify(checks.filter((c) => !c.ok)),
  );
  const tables = tablesFromMigrations();
  assert.equal(checks.length, tables.length + callableFunctions().length + 1);
  for (const t of tables)
    assert.ok(
      seen.some((s) => s.url === `${URL_}/rest/v1/${t}?select=*&limit=1` && s.method === 'GET'),
      `reads ${t}`,
    );
  assert.ok(seen.some((s) => s.url === `${URL_}/rest/v1/rpc/enrollment` && s.method === 'POST'));
  assert.ok(seen.every((s) => s.headers.apikey === KEY && s.headers.Authorization === `Bearer ${KEY}`));
  assert.ok(seen.some((s) => s.url.endsWith('/auth/v1/.well-known/jwks.json')));
});

test('a table that anon can read fails the run, even when the list is empty', async () => {
  const { fetch } = fake((p) => (p === '/rest/v1/sessions' ? [200, '[]'] : goodAnswer(p)));
  const failed = (await runSmoke({ url: URL_, anonKey: KEY, fetch })).filter((c) => !c.ok);
  assert.deepEqual(
    failed.map((c) => c.name),
    ['anon cannot read sessions'],
  );
  assert.match(failed[0]?.detail ?? '', /anon got HTTP 200/);
});

test('a function that anon can call (enrollment answers 200) fails the run', async () => {
  const { fetch } = fake((p) => (p === '/rest/v1/rpc/enrollment' ? [200, '{"state":"unknown"}'] : goodAnswer(p)));
  const failed = (await runSmoke({ url: URL_, anonKey: KEY, fetch })).filter((c) => !c.ok);
  assert.deepEqual(
    failed.map((c) => c.name),
    ['anon cannot call enrollment()'],
  );
});

test('an empty JWKS, a JWKS that is not JSON and a JWKS error each fail', async () => {
  for (const [status, body] of [
    [200, '{"keys":[]}'],
    [200, '<html>'],
    [500, 'boom'],
  ] as const) {
    const { fetch } = fake((p) => (p.endsWith('jwks.json') ? [status, body] : goodAnswer(p)));
    const failed = (await runSmoke({ url: URL_, anonKey: KEY, fetch })).filter((c) => !c.ok);
    assert.deepEqual(
      failed.map((c) => c.name),
      ['the JWKS has a key'],
      `${status} ${body}`,
    );
  }
});

test('an outage is a failure, not a pass: a request that gets no answer fails its check with the reason', async () => {
  const dead: Fetch = async () => {
    throw new Error('connect ECONNREFUSED');
  };
  const checks = await runSmoke({ url: URL_, anonKey: KEY, fetch: dead });
  assert.ok(checks.every((c) => !c.ok && /no answer: connect ECONNREFUSED/.test(c.detail)));
});

test('403 and a 42501 body count as refused, 404 only for a table nobody is meant to reach, a 5xx never', async () => {
  const { fetch } = fake((p) =>
    p === '/rest/v1/_migrations'
      ? [404, '{}']
      : p === '/rest/v1/invites'
        ? [403, '{}']
        : p === '/rest/v1/blocks'
          ? [400, '{"code":"42501"}']
          : p === '/rest/v1/schedules'
            ? [503, 'down']
            : goodAnswer(p),
  );
  const failed = (await runSmoke({ url: URL_, anonKey: KEY, fetch })).filter((c) => !c.ok);
  assert.deepEqual(
    failed.map((c) => c.name),
    ['anon cannot read schedules'],
  );
});

test('a table of the contract that is missing from the schema cache fails with its own message', async () => {
  const { fetch } = fake((p) => (p === '/rest/v1/sessions' ? [404, '{"code":"PGRST205"}'] : goodAnswer(p)));
  const failed = (await runSmoke({ url: URL_, anonKey: KEY, fetch })).filter((c) => !c.ok);
  assert.deepEqual(
    failed.map((c) => c.name),
    ['anon cannot read sessions'],
  );
  assert.match(failed[0]?.detail ?? '', /missing from the schema cache/);
});

test('a function answering 404 (PGRST202) fails: it is not a refusal, it may be a leaked grant called with the wrong arguments', async () => {
  const { fetch } = fake((p) => (p === '/rest/v1/rpc/report_error' ? [404, '{"code":"PGRST202"}'] : goodAnswer(p)));
  const failed = (await runSmoke({ url: URL_, anonKey: KEY, fetch })).filter((c) => !c.ok);
  assert.deepEqual(
    failed.map((c) => c.name),
    ['anon cannot call report_error()'],
  );
  assert.match(failed[0]?.detail ?? '', /PGRST202/);
});

test("RPC_ARGS (and a deployment's rpcArgs) cannot drift: its keys equal the argument names of every callable function in the migrated catalog", async () => {
  const db = await makeScratchDb({ instanceDir: INSTANCE_DIR });
  try {
    const rows = (await db.query("select p.proname, p.proargnames, p.pronargs from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'")).rows;
    const names = callableFunctions();
    const args = { ...RPC_ARGS, ...instanceContract().rpcArgs };
    assert.equal(new Set(names).size, names.length, 'no function listed twice');
    assert.deepEqual(Object.keys(args).sort(), [...names].sort());
    for (const name of names) {
      const row = rows.find((r) => r.proname === name);
      assert.ok(row, `${name} exists`);
      const inputs = ((row.proargnames as string[] | null) ?? []).slice(0, Number(row.pronargs));
      assert.deepEqual(Object.keys(args[name] ?? {}).sort(), [...inputs].sort(), `${name}: RPC_ARGS names the real parameters`);
    }
  } finally {
    await db.close();
  }
});

test('the project address must be https (or localhost) and loses any path', () => {
  assert.equal(projectUrl('https://abcdefgh.supabase.co/rest/v1/'), URL_);
  assert.equal(projectUrl('http://127.0.0.1:54321'), 'http://127.0.0.1:54321');
  assert.throws(() => projectUrl('http://abcdefgh.supabase.co'), /https/);
  assert.throws(() => projectUrl('not a url'), /not a URL/);
});

test('the CLI refuses to run without both variables, and without reading an env file', async () => {
  const run = (env: Record<string, string>) =>
    new Promise<{ status: number | null; stderr: string; stdout: string }>((resolve) => {
      const child = spawn(process.execPath, [join(ROOT, 'scripts', 'smoke.ts')], { env: { PATH: process.env.PATH ?? '', ...env } });
      let stderr = '';
      let stdout = '';
      child.stderr.on('data', (c: Buffer) => (stderr += c));
      child.stdout.on('data', (c: Buffer) => (stdout += c));
      child.on('close', (status) => resolve({ status, stderr, stdout }));
    });
  const none = await run({});
  assert.equal(none.status, 2);
  assert.match(none.stderr, /needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY/);
  const half = await run({ VITE_SUPABASE_URL: URL_ });
  assert.equal(half.status, 2);
  const http = await run({ VITE_SUPABASE_URL: 'http://abcdefgh.supabase.co', VITE_SUPABASE_ANON_KEY: KEY });
  assert.equal(http.status, 2);
  assert.ok(!http.stdout.includes(KEY) && !http.stderr.includes(KEY));
});

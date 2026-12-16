import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { DEFAULT_OPERATOR } from '../frontend/src/operatorFacts.ts';
import { type Check, type DoctorInput, diagnose } from './doctor.ts';
import { diagnoseSupabase, type Fetch, NETLIFY_ARGS, NETLIFY_ENV, type NetlifyRun, readNetlify, readSupabase } from './doctor-platforms.ts';

const URL_OF_PROJECT = 'https://abcdefghijklmnopqrst.supabase.co';
const TOKEN = 'sbp_dummy_token_for_tests';
const PLACEHOLDER = 'placeholder-never-printed';
/** The shape of `GET /v1/projects/{ref}/config/auth` for a project set up as the checklist says (fields trimmed to those read, plus the SMTP password). */
const GOOD = {
  external_email_enabled: true,
  mailer_autoconfirm: false,
  mailer_otp_length: 6,
  hook_before_user_created_enabled: true,
  hook_before_user_created_uri: 'pg-functions://postgres/public/hook_before_user_created',
  smtp_host: 'smtp.example.com',
  smtp_pass: PLACEHOLDER,
  disable_signup: false,
};
const base: DoctorInput = {
  nodeVersion: '22.22.1',
  env: {},
  instance: { brand: 'Spotter', operator: DEFAULT_OPERATOR, source: 'own file', icons: 'logo' },
  remotes: ['origin', 'upstream'],
  github: { skipped: 'not under test' },
  notes: [],
};
const supabaseChecks = (checks: Check[]) => checks.filter((c) => c.name.startsWith('supabase')).map((c) => [c.name, c.level]);
/** A fake fetch answering one recorded-shape body (or a status, or a thrown error), and what it was asked. */
const fakeFetch = (answer: { status: number; body?: unknown } | Error): Fetch & { calls: { url: string; headers: Record<string, string> }[] } => {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const fn: Fetch = async (url, init) => {
    calls.push({ url, headers: init.headers });
    if (answer instanceof Error) throw answer;
    // Through JSON, as the wire carries it: a field set to undefined is absent.
    return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, json: async () => JSON.parse(JSON.stringify(answer.body ?? null)) };
  };
  return Object.assign(fn, { calls });
};

test('the Supabase auth settings map to one check per launch-blocking setting, a warning when wrong, and the answer never reaches the output', async () => {
  const run = async (body: Record<string, unknown>, env: Record<string, string> = {}) => {
    const fetch = fakeFetch({ status: 200, body: { ...GOOD, ...body } });
    const checks = diagnose({ ...base, env, supabase: await readSupabase(TOKEN, URL_OF_PROJECT, fetch) });
    return { checks, fetch };
  };
  const { checks, fetch } = await run({});
  assert.deepEqual(supabaseChecks(checks), [
    ['supabase project', 'info'],
    ['supabase Confirm email', 'ok'],
    ['supabase Email OTP length', 'ok'],
    ['supabase Before User Created hook', 'ok'],
    ['supabase SMTP', 'ok'],
    ['supabase sign-ups', 'ok'],
  ]);
  // One GET for the project of VITE_SUPABASE_URL; the token travels in the header alone.
  assert.equal(fetch.calls.length, 1);
  assert.equal(fetch.calls[0]?.url, 'https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/config/auth');
  assert.equal(fetch.calls[0]?.headers.Authorization, `Bearer ${TOKEN}`);
  assert.match(checks.find((c) => c.name === 'supabase project')?.detail ?? '', /^abcdefghijklmnopqrst /, 'names the project it checked');

  // [what differs, the check, its level, what the line says]
  const rows: [Record<string, unknown>, Record<string, string>, string, RegExp][] = [
    [{ mailer_autoconfirm: true }, {}, 'supabase Confirm email', /^off: .*step 2\)$/],
    [{ external_email_enabled: false }, {}, 'supabase Confirm email', /Email provider is off.*step 2/],
    [{ mailer_otp_length: 8 }, {}, 'supabase Email OTP length', /Supabase sends 8 digits and VITE_OTP_LENGTH differs.*step 5/],
    [{ mailer_otp_length: 6 }, { VITE_OTP_LENGTH: '8' }, 'supabase Email OTP length', /VITE_OTP_LENGTH differs/],
    [{ hook_before_user_created_enabled: false }, {}, 'supabase Before User Created hook', /^LAUNCH-BLOCKING, off: .*step 8\)$/],
    [{ hook_before_user_created_uri: 'pg-functions://postgres/public/other_hook' }, {}, 'supabase Before User Created hook', /not the Postgres function public\.hook_before_user_created/],
    [{ smtp_host: '' }, {}, 'supabase SMTP', /no custom sender.*step 4/],
    [{ disable_signup: true }, {}, 'supabase sign-ups', /"Allow new users to sign up" is off.*step 8/],
    [{ mailer_otp_length: undefined }, {}, 'supabase Email OTP length', /the answer has no mailer_otp_length/],
    [{ smtp_host: undefined }, {}, 'supabase SMTP', /the answer has no smtp_host/],
    [{ hook_before_user_created_uri: undefined }, {}, 'supabase Before User Created hook', /the answer has no hook_before_user_created_uri/],
  ];
  for (const [body, env, name, detail] of rows) {
    const result = await run(body, env);
    const check = result.checks.find((c) => c.name === name);
    assert.equal(check?.level, 'warn', `${name} ${JSON.stringify(body)}`);
    assert.match(check?.detail ?? '', detail);
    assert.match(check?.detail ?? '', /docs\/runbooks\/supabase-cutover\.md#settings/);
  }
  const printed = JSON.stringify((await run({ mailer_otp_length: 8 }, { VITE_OTP_LENGTH: '7' })).checks);
  for (const never of [PLACEHOLDER, 'smtp.example.com', TOKEN, 'pg-functions']) assert.ok(!printed.includes(never), never);
});

test('without the token, or with an unhosted URL, the Supabase check is one info line; an API or network error is one warning', async () => {
  const one = (checks: Check[]) => checks.filter((c) => c.name.startsWith('supabase'));
  const unused = fakeFetch(new Error('must not be called'));
  const noToken = one(diagnoseSupabase(await readSupabase(undefined, URL_OF_PROJECT, unused), {}));
  assert.deepEqual(
    noToken.map((c) => c.level),
    ['info'],
  );
  assert.match(noToken[0]?.detail ?? '', /set SUPABASE_ACCESS_TOKEN in the shell/);
  assert.match(one(diagnoseSupabase(await readSupabase(TOKEN, 'http://localhost:54321', unused), {}))[0]?.detail ?? '', /not a hosted project URL/);
  assert.equal(unused.calls.length, 0, 'no request without a token and a hosted project');

  const cases: [Fetch, RegExp][] = [
    [fakeFetch({ status: 401 }), /HTTP 401: the token was refused/],
    [fakeFetch({ status: 500 }), /HTTP 500\)/],
    // Node's fetch: a TypeError('fetch failed') with the real reason in `cause`.
    [fakeFetch(new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND api.supabase.com'), { code: 'ENOTFOUND' }) })), /\(fetch failed: ENOTFOUND\)/],
    [fakeFetch(new TypeError('fetch failed', { cause: new Error('certificate has expired') })), /\(fetch failed: certificate has expired\)/],
  ];
  for (const [fetch, detail] of cases) {
    const checks = one(diagnoseSupabase(await readSupabase(TOKEN, URL_OF_PROJECT, fetch), {}));
    assert.deepEqual(
      checks.map((c) => c.level),
      ['warn'],
    );
    assert.match(checks[0]?.detail ?? '', detail);
    assert.match(checks[0]?.detail ?? '', /of project abcdefghijklmnopqrst /);
    assert.ok(!checks[0]?.detail.includes(TOKEN));
  }
});

test('Netlify: the CLI lists the production build variable names, a missing required one warns, values are dropped; no CLI or no link is one info line', () => {
  const answer = (names: string[]): NetlifyRun => {
    const run: NetlifyRun = (args) => {
      assert.deepEqual(args, NETLIFY_ARGS);
      return { ok: true, stdout: JSON.stringify(Object.fromEntries(names.map((n) => [n, PLACEHOLDER]))) };
    };
    return run;
  };
  const netlifyChecks = (run: NetlifyRun, input: Partial<DoctorInput> = {}) => diagnose({ ...base, ...input, netlify: readNetlify(run) }).filter((c) => c.name.startsWith('netlify'));
  const all = ['DATABASE_URL_DIRECT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_SUPPORT_EMAIL', 'VITE_OTP_LENGTH'];
  assert.deepEqual(
    netlifyChecks(answer(all)).map((c) => [c.name, c.level]),
    [['netlify', 'ok']],
  );
  const missing = netlifyChecks(answer(['DATABASE_URL_DIRECT', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY', 'VITE_GOOGLE_CLIENT_ID']));
  assert.deepEqual(
    missing.map((c) => [c.name, c.level]),
    [
      ['netlify VITE_SUPPORT_EMAIL', 'warn'],
      ['netlify VITE_OTP_LENGTH', 'warn'],
    ],
  );
  assert.match(missing[0]?.detail ?? '', /launch-blocking/);
  assert.ok(!JSON.stringify(missing).includes(PLACEHOLDER));
  // Read, Netlify joins the upgrade notes: a required name missing there warns like one missing on GitHub.
  const notes = [{ version: 'v9.0.0', renamed: [], required: [{ name: 'NEW_SITE', where: ['netlify' as const] }], removed: [] }];
  const noted = netlifyChecks(answer(all), { notes }).find((c) => c.name === 'netlify NEW_SITE');
  assert.equal(noted?.level, 'warn');
  assert.match(noted?.detail ?? '', /required since v9\.0\.0; add it in Site configuration, Environment variables/);

  const cases: [NetlifyRun, RegExp][] = [
    [() => ({ ok: false, missing: true }), /^not checked \(the Netlify CLI is not installed\): .*check DATABASE_URL_DIRECT/],
    [() => ({ ok: false, missing: false }), /netlify link.*NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN/],
    [() => ({ ok: true, stdout: `${PLACEHOLDER} is not JSON` }), /unexpected answer/],
  ];
  for (const [run, detail] of cases) {
    const checks = netlifyChecks(run);
    assert.deepEqual(
      checks.map((c) => c.level),
      ['info'],
    );
    assert.match(checks[0]?.detail ?? '', detail);
    assert.ok(!checks[0]?.detail.includes(PLACEHOLDER));
  }
});

test("doctor's Netlify list is the required and launch-blocking rows of docs/self-hosting.md that say Netlify", () => {
  const doc = readFileSync(join(import.meta.dirname, '..', 'docs', 'self-hosting.md'), 'utf8');
  const rows = [...doc.matchAll(/^\| `([A-Z_]+)` \| ([^|]+) \| ([^|]+) \|/gm)]
    .filter((m) => m[2]?.includes('Netlify') && /^(Required|Launch-blocking)$/.test(m[3]?.trim() ?? ''))
    .map((m) => [m[1], m[3]?.trim().toLowerCase()]);
  assert.deepEqual(
    NETLIFY_ENV.filter((row) => row.need !== 'optional')
      .map((row) => [row.name, row.need])
      .sort(),
    rows.sort(),
  );
});

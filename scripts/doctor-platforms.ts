/**
 * The read-only checks `npm run doctor` makes on the two platforms `gh` cannot reach: the Supabase project's auth settings
 * (the Management API, with a personal access token from the shell) and the Netlify site's variable names (the Netlify CLI).
 * Both are optional: without the token or the CLI, doctor prints one info line each. Neither prints a value: the Supabase
 * answer is narrowed to the settings checked the moment it arrives (it also carries the SMTP password), and the Netlify
 * answer to its names.
 */
import { spawnSync } from 'node:child_process';
import { DEFAULT_CODE_LENGTH, parseCodeLength } from '../frontend/src/codeLength.ts';
import type { Check } from './doctor.ts';

/**
 * The auth settings the checks read: the fields of `GET /v1/projects/{ref}/config/auth`
 * (https://supabase.com/docs/reference/api/v1-get-auth-service-config), each null when the answer lacks it.
 */
export interface AuthSettings {
  /** `external_email_enabled`: the Email provider. */
  emailEnabled: boolean | null;
  /** `mailer_autoconfirm`: true is "Confirm email" off. */
  autoconfirm: boolean | null;
  /** `mailer_otp_length`. */
  otpLength: number | null;
  /** `hook_before_user_created_enabled`. */
  hookEnabled: boolean | null;
  /** Whether `hook_before_user_created_uri` names `public.hook_before_user_created`; the URI itself is not kept. */
  hookIsOurs: boolean | null;
  /** Whether `smtp_host` is set; the host itself is not kept. */
  smtpSet: boolean | null;
  /** `disable_signup`: true is "Allow new users to sign up" off. */
  signupDisabled: boolean | null;
}

/** What doctor learned from Supabase: the settings, why it did not ask (info), or why asking failed (a warning). */
export type SupabaseFacts = { settings: AuthSettings; ref: string } | { skipped: string } | { error: string; ref: string };

/** The part of `fetch` doctor uses. Injected, so a test feeds a recorded-shape answer and never reaches the network. */
export type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

/** One `netlify` run: its stdout, or that the CLI is not installed, or that it failed (not linked, not signed in). */
export type NetlifyResult = { ok: true; stdout: string } | { ok: false; missing: boolean };
export type NetlifyRun = (args: string[]) => NetlifyResult;
/** The names of the site's production build variables, or why they were not read (an info line). */
export type NetlifyFacts = { names: string[] } | { skipped: string };

type Need = 'required' | 'launch-blocking' | 'optional';

export const SUPABASE_TOKEN = 'SUPABASE_ACCESS_TOKEN';
const MANAGEMENT_API = 'https://api.supabase.com/v1';
const HOSTED_PROJECT = /^([a-z0-9]+)\.supabase\.co$/;
/** A Postgres hook's URI (https://supabase.com/docs/guides/auth/auth-hooks): `pg-functions://<database>/<schema>/<function>`. */
const OUR_HOOK = /^pg-functions:\/\/[^/]+\/public\/hook_before_user_created$/;
const CHECKLIST = 'docs/runbooks/supabase-cutover.md#settings';
const TIMEOUT_MS = 15_000;
/** Lists the variables a production build gets (`--scope builds`), the context of the site's one deployed branch. */
export const NETLIFY_ARGS = ['env:list', '--json', '--context', 'production', '--scope', 'builds'];

/**
 * The site's build variables: the rows of docs/self-hosting.md "Variables" that say Netlify, but for DATABASE_CA and
 * DATABASE_TLS, which only an unusual database host needs (doctor-platforms.test.ts keeps the others equal to the table).
 */
export const NETLIFY_ENV: { name: string; need: Need; why: string }[] = [
  { name: 'DATABASE_URL_DIRECT', need: 'required', why: 'the build migrates the database with it, so every deploy fails' },
  { name: 'VITE_SUPABASE_URL', need: 'required', why: 'the app cannot reach your Supabase project' },
  { name: 'VITE_SUPABASE_ANON_KEY', need: 'required', why: 'the app cannot reach your Supabase project' },
  { name: 'VITE_GOOGLE_CLIENT_ID', need: 'optional', why: 'unset, no Google sign-in' },
  { name: 'VITE_SUPPORT_EMAIL', need: 'launch-blocking', why: 'the support links and the crash screen lose their contact' },
  { name: 'VITE_OTP_LENGTH', need: 'launch-blocking', why: "the app asks for 6 digits: set it to Supabase's Email OTP length" },
];

const step = (n: number): string => `${CHECKLIST}, step ${n}`;
const bool = (value: unknown): boolean | null => (typeof value === 'boolean' ? value : null);
/** Whether a string field is filled, or null when the answer lacks it (a null value counts as present and empty). */
const filled = (answer: Record<string, unknown>, field: string): boolean | null => {
  if (!(field in answer)) return null;
  const value = answer[field];
  return typeof value === 'string' && value.trim() !== '';
};

/** The settings checked, picked from the answer; everything else in it (the SMTP password among it) is dropped here. */
export function authSettings(json: unknown): AuthSettings {
  const answer = (json ?? {}) as Record<string, unknown>;
  const otp = answer.mailer_otp_length;
  const uri = answer.hook_before_user_created_uri;
  return {
    emailEnabled: bool(answer.external_email_enabled),
    autoconfirm: bool(answer.mailer_autoconfirm),
    otpLength: typeof otp === 'number' && Number.isInteger(otp) ? otp : null,
    hookEnabled: bool(answer.hook_before_user_created_enabled),
    hookIsOurs: 'hook_before_user_created_uri' in answer ? typeof uri === 'string' && OUR_HOOK.test(uri.trim()) : null,
    smtpSet: filled(answer, 'smtp_host'),
    signupDisabled: bool(answer.disable_signup),
  };
}

/** The project ref of a hosted project URL (`https://<ref>.supabase.co`), or null. */
function projectRef(url: string | undefined): string | null {
  try {
    const parsed = new URL((url ?? '').trim());
    return parsed.protocol === 'https:' ? (HOSTED_PROJECT.exec(parsed.hostname)?.[1] ?? null) : null;
  } catch {
    return null;
  }
}

/** Reads the project's auth settings with the token, a GET. Never throws: a network or API error is returned. */
export async function readSupabase(token: string | undefined, supabaseUrl: string | undefined, fetchFn: Fetch): Promise<SupabaseFacts> {
  if (token === undefined || token.trim() === '') return { skipped: 'no token' };
  const ref = projectRef(supabaseUrl);
  if (ref === null) return { skipped: 'VITE_SUPABASE_URL is not a hosted project URL (https://<ref>.supabase.co)' };
  try {
    const response = await fetchFn(`${MANAGEMENT_API}/projects/${ref}/config/auth`, {
      headers: { Authorization: `Bearer ${token.trim()}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      const why = response.status === 401 || response.status === 403 ? ': the token was refused' : response.status === 404 ? ': no such project for this token' : '';
      return { error: `HTTP ${response.status}${why}`, ref };
    }
    return { settings: authSettings(await response.json()), ref };
  } catch (error) {
    return { error: fetchFailure(error), ref };
  }
}

/**
 * Why a fetch failed. Node's fetch rejects with `TypeError('fetch failed')` and the real cause (DNS, refused, TLS) in
 * `cause`, with a `code`; a timeout is a `TimeoutError`. None of them carries the token, which only the header holds.
 */
function fetchFailure(error: unknown): string {
  const { name, message, cause } = error as { name?: string; message?: string; cause?: { code?: unknown; message?: unknown } };
  if (name === 'TimeoutError') return `no answer within ${TIMEOUT_MS / 1000} s`;
  const why = typeof cause?.code === 'string' ? cause.code : typeof cause?.message === 'string' ? cause.message : '';
  const text = message ?? String(error);
  return why === '' ? text : `${text}: ${why}`;
}

/** A setting the answer did not carry: a warning, so the strict gate does not pass on what was not seen. */
const unread = (name: string, field: string, n: number): Check => ({ level: 'warn', name, detail: `the answer has no ${field}: check it in the dashboard (${step(n)})` });

/** The launch-blocking settings of the Supabase checklist, each a warning when wrong (a failure with --strict). */
export function diagnoseSupabase(facts: SupabaseFacts, env: Record<string, string | undefined>): Check[] {
  if ('skipped' in facts) {
    const detail =
      facts.skipped === 'no token'
        ? `not checked: set ${SUPABASE_TOKEN} in the shell (a personal access token: supabase.com/dashboard/account/tokens; never in an env file) to check the settings of ${CHECKLIST}`
        : `not checked: ${facts.skipped}; check the settings of ${CHECKLIST} by hand`;
    return [{ level: 'info', name: 'supabase', detail }];
  }
  if ('error' in facts) {
    return [{ level: 'warn', name: 'supabase', detail: `could not read the auth settings of project ${facts.ref} (${facts.error}): check the settings of ${CHECKLIST} by hand` }];
  }
  const s = facts.settings;
  const checks: Check[] = [{ level: 'info', name: 'supabase project', detail: `${facts.ref} (from VITE_SUPABASE_URL): the auth settings below are this project's` }];

  const confirm = 'supabase Confirm email';
  if (s.emailEnabled === false)
    checks.push({ level: 'warn', name: confirm, detail: `the Email provider is off: nobody can sign in with a code. Turn it on, Authentication, Providers, Email (${step(2)})` });
  else if (s.autoconfirm === null) checks.push(unread(confirm, 'mailer_autoconfirm', 2));
  else if (s.autoconfirm) {
    checks.push({ level: 'warn', name: confirm, detail: `off: an unconfirmed sign-up could take over an enrolled address. Turn it on, Authentication, Providers, Email (${step(2)})` });
  } else checks.push({ level: 'ok', name: confirm, detail: 'on' });

  const otp = 'supabase Email OTP length';
  const expected = parseCodeLength(env.VITE_OTP_LENGTH);
  if (s.otpLength === null) checks.push(unread(otp, 'mailer_otp_length', 5));
  else if (s.otpLength === expected) checks.push({ level: 'ok', name: otp, detail: `${s.otpLength} digits, as VITE_OTP_LENGTH` });
  else {
    checks.push({
      level: 'warn',
      name: otp,
      detail: `Supabase sends ${s.otpLength} digits and VITE_OTP_LENGTH differs (unset counts as ${DEFAULT_CODE_LENGTH}): nobody can sign in with a code. Make the two equal (${step(5)})`,
    });
  }

  const hook = 'supabase Before User Created hook';
  if (s.hookEnabled === null) checks.push(unread(hook, 'hook_before_user_created_enabled', 8));
  else if (!s.hookEnabled) {
    checks.push({
      level: 'warn',
      name: hook,
      detail: `LAUNCH-BLOCKING, off: anyone with the anon key can create accounts. Authentication, Hooks, Before User Created, type Postgres, function public.hook_before_user_created (${step(8)})`,
    });
  } else if (s.hookIsOurs === null) checks.push(unread(hook, 'hook_before_user_created_uri', 8));
  else if (!s.hookIsOurs) {
    checks.push({ level: 'warn', name: hook, detail: `LAUNCH-BLOCKING: on, but not the Postgres function public.hook_before_user_created: point it there (${step(8)})` });
  } else checks.push({ level: 'ok', name: hook, detail: 'on: public.hook_before_user_created' });

  const smtp = 'supabase SMTP';
  if (s.smtpSet === null) checks.push(unread(smtp, 'smtp_host', 4));
  else if (s.smtpSet) checks.push({ level: 'ok', name: smtp, detail: 'a custom sender is set' });
  else {
    checks.push({ level: 'warn', name: smtp, detail: `no custom sender: the built-in one sends only a few emails an hour. Set one, Authentication, Providers, Email (${step(4)})` });
  }

  const signups = 'supabase sign-ups';
  if (s.signupDisabled === null) checks.push(unread(signups, 'disable_signup', 8));
  else if (s.signupDisabled) {
    checks.push({ level: 'warn', name: signups, detail: `"Allow new users to sign up" is off: invitees cannot sign up. Turn it on: the hook decides who may (${step(8)})` });
  } else checks.push({ level: 'ok', name: signups, detail: 'allowed (the hook decides who may)' });
  return checks;
}

/** The variable names of `netlify env:list --json` (an object of name to value); the values are dropped here. */
export function readNetlify(run: NetlifyRun): NetlifyFacts {
  const result = run(NETLIFY_ARGS);
  if (!result.ok) {
    return result.missing
      ? { skipped: 'the Netlify CLI is not installed' }
      : { skipped: 'the Netlify CLI could not list the site variables: link it (`netlify link`, `netlify login`), or set NETLIFY_SITE_ID and NETLIFY_AUTH_TOKEN in the shell' };
  }
  try {
    const answer: unknown = JSON.parse(result.stdout);
    if (answer === null || typeof answer !== 'object' || Array.isArray(answer)) return { skipped: 'unexpected answer from netlify env:list' };
    return { names: Object.keys(answer) };
  } catch {
    // The output is never printed: it holds values.
    return { skipped: 'unexpected answer from netlify env:list' };
  }
}

/** The site's production build variables against the table: a missing required or launch-blocking one warns. */
export function diagnoseNetlify(names: string[]): Check[] {
  const missing = NETLIFY_ENV.filter((row) => row.need !== 'optional' && !names.includes(row.name));
  if (missing.length === 0) return [{ level: 'ok', name: 'netlify', detail: 'the production build has every required variable (names compared, values not read)' }];
  return missing.map((row) => ({
    level: 'warn',
    name: `netlify ${row.name}`,
    detail: `not set for production builds${row.need === 'launch-blocking' ? ' (launch-blocking)' : ''}: ${row.why}. Site configuration, Environment variables`,
  }));
}

/**
 * The real `netlify` run: output captured, never shown; a failure keeps only whether the CLI is there. Not handled: on
 * Windows npm installs the CLI as `netlify.cmd`, which spawnSync without a shell does not find, so doctor reports it as not
 * installed there.
 */
export const netlifyCli: NetlifyRun = (args) => {
  const result = spawnSync('netlify', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: TIMEOUT_MS });
  if (result.error) return { ok: false, missing: (result.error as NodeJS.ErrnoException).code === 'ENOENT' };
  return result.status === 0 ? { ok: true, stdout: result.stdout } : { ok: false, missing: false };
};

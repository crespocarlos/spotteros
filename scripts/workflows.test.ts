// The workflow files are code that holds secrets. These checks guard what a wrong edit would turn into a leak or
// a lost database, and nothing else: what runs is pinned, no job reads a secret it was not given on purpose, the
// scheduled jobs stay off in a fork, the migration and the backup keep their safety properties, the local-Supabase
// e2e stays manual and local, the block run's
// alert reaches its tested script whatever the generator did, with a gh-only fallback when that script cannot run.
// Step names, inputs and the wording of scripts are not checked here; `actionlint` (the CI job) checks the syntax.
// Text checks: no YAML parser is a direct dependency. The alert step's shell alone is also run, with a fake node and gh.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_TIME_BUDGET_MINUTES } from '../coach/config.ts';
import { BACKUP_FRESHNESS_DAYS, WORKFLOW_NEEDS } from './doctor.ts';

const DIR = join(import.meta.dirname, '..', '.github', 'workflows');
const files = readdirSync(DIR).filter((f) => f.endsWith('.yml'));
const read = (name: string): string => readFileSync(join(DIR, name), 'utf8');
/** The text without comment lines, so a promise in a comment does not satisfy a check. */
const code = (name: string): string =>
  read(name)
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');
/** The top-level triggers of a workflow (`schedule`, `workflow_dispatch`, ...). */
const triggers = (w: string): string[] => [...(/^on:\s*\n((?: {2,}.*\n|\s*\n)+)/m.exec(w)?.[1] ?? '').matchAll(/^ {2}([a-z_]+):/gm)].map((m) => String(m[1]));
/** Each job of a workflow as its own text, starting at its name. */
const jobsOf = (w: string): string[] => (w.split(/^jobs:\s*$/m)[1] ?? '').split(/^ {2}(?=[a-z][\w-]*:\s*$)/m).filter((b) => /^[a-z][\w-]*:/.test(b));

/**
 * The secrets each workflow may read: the needed and optional ones of WORKFLOW_NEEDS, the table `npm run doctor`
 * checks GitHub against. A new workflow, or a new secret in an old one, fails here until it is listed there: the
 * point is that someone decides it (the smoke check and CI must never hold a database or model key).
 */
const SECRETS: Record<string, string[]> = Object.fromEntries(Object.entries(WORKFLOW_NEEDS).map(([f, n]) => [f, [...n.secrets, ...n.optionalSecrets].sort()]));
const namesUsed = (f: string, kind: 'secrets' | 'vars'): string[] => [...new Set([...code(f).matchAll(new RegExp(`\\b${kind}\\.([A-Za-z_]\\w*)`, 'g'))].map((m) => String(m[1])))].sort();

test('every action is pinned to a full commit SHA with its version in a comment, and every job has a timeout', () => {
  for (const f of files) {
    for (const m of code(f).matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)) {
      assert.match(String(m[1]), /@[0-9a-f]{40}$/, `${f}: ${m[1]} must be pinned by SHA`);
      assert.match(String(m[2]), /#\s*v\d/, `${f}: ${m[1]} needs its version in a comment`);
    }
    const jobs = jobsOf(code(f));
    assert.ok(jobs.length > 0, `${f}: no jobs found`);
    for (const job of jobs) assert.match(job, /^ {4}timeout-minutes:\s*\d+/m, `${f}: job ${job.split(':')[0]} needs timeout-minutes`);
  }
});

test('no workflow interpolates an input or a secret straight into a shell script', () => {
  for (const f of files) {
    for (const block of code(f)
      .split(/^\s+run:/m)
      .slice(1)) {
      const script = block.split(/\n\s+- name:|\n\s+- uses:/)[0] ?? '';
      assert.ok(!/\$\{\{\s*(inputs|github\.event|secrets)\./.test(script), `${f}: pass inputs and secrets through env`);
    }
  }
});

test('each workflow reads only the secrets listed for it, and no workflow inherits them all', () => {
  for (const f of files) {
    const allowed = SECRETS[f];
    assert.ok(allowed, `${f}: list the secrets this workflow may read in WORKFLOW_NEEDS (scripts/doctor.ts)`);
    assert.deepEqual(namesUsed(f, 'secrets'), allowed, `${f}: the secrets it reads`);
    assert.ok(!/secrets:\s*inherit|toJSON\(\s*secrets\s*\)|secrets\[/.test(code(f)), `${f}: secrets are named one by one`);
  }
});

test("doctor's WORKFLOW_NEEDS names every variable each workflow reads and the environment its jobs run in", () => {
  assert.deepEqual(Object.keys(WORKFLOW_NEEDS).sort(), [...files].sort(), 'one entry per workflow file');
  for (const f of files) {
    const needs = WORKFLOW_NEEDS[f];
    assert.ok(needs, f);
    assert.deepEqual(namesUsed(f, 'vars'), [...needs.optionalVariables].sort(), `${f}: the variables it reads`);
    const environments = [...new Set(jobsOf(code(f)).flatMap((job) => /^ {4}environment:\s*(\S+)\s*$/m.exec(job)?.slice(1) ?? []))];
    assert.deepEqual(environments, needs.environment ? [needs.environment] : [], `${f}: the environment its jobs run in`);
  }
});

test('every job of a workflow with a schedule is gated on ENABLE_SCHEDULED for the schedule trigger only, and a manual dispatch still exists', () => {
  const gate = "github.event_name != 'schedule' || vars.ENABLE_SCHEDULED == 'true'";
  const scheduled = files.filter((f) => triggers(code(f)).includes('schedule'));
  assert.deepEqual(scheduled, ['backup.yml', 'generate-workout.yml', 'smoke.yml', 'template-update.yml'], 'the workflows that run on a schedule');
  for (const f of scheduled) {
    const w = code(f);
    assert.ok(triggers(w).includes('workflow_dispatch'), `${f}: a manual dispatch must stay`);
    const jobs = jobsOf(w);
    assert.ok(jobs.length > 0, `${f}: no jobs found`);
    for (const job of jobs) {
      const name = job.split(':')[0];
      const cond = /^ {4}if:\s*(.+)$/m.exec(job)?.[1] ?? '';
      // The gate is the whole condition, or the first operand of an `&&` (so it cannot be switched off by an `||` branch).
      assert.ok(cond === gate || cond.startsWith(`(${gate}) && `), `${f}: job ${name} needs the ENABLE_SCHEDULED gate`);
    }
  }
});

test('the local-Supabase e2e starts only by hand, reads no secret or variable, and never forces a migration onto another host', () => {
  const w = code('e2e-supabase.yml');
  assert.deepEqual(triggers(w), ['workflow_dispatch'], 'not on a pull request, a push or a schedule');
  assert.deepEqual([...namesUsed('e2e-supabase.yml', 'secrets'), ...namesUsed('e2e-supabase.yml', 'vars')], []);
  assert.match(w, /supabase start --workdir e2e\/local-supabase /, 'the database is the one started on the runner');
  assert.ok(!/--yes|--prod/.test(w), 'without --yes, `npm run migrate` refuses a host that is not local');
});

test("the Dependabot closer runs only outside the template, by the template's numeric id, and only on a Dependabot pull request", () => {
  const w = code('dependabot-scope.yml');
  assert.deepEqual(triggers(w), ['pull_request']);
  const jobs = jobsOf(w);
  assert.ok(jobs.length > 0, 'no jobs found');
  for (const job of jobs) {
    // The id (crespocarlos/spotteros) survives a rename or a transfer; a name check would start closing the template's own bumps.
    assert.match(job, /^ {4}if: github\.repository_id != 1491154942 && github\.event\.pull_request\.user\.login == 'dependabot\[bot\]'$/m);
  }
});

test("the template update runs only outside the template, by the template's numeric id", () => {
  for (const job of jobsOf(code('template-update.yml'))) {
    // Run in the template, it would merge the template into itself and open a pull request there.
    assert.match(job, /^ {4}if: \(github\.event_name != 'schedule' \|\| vars\.ENABLE_SCHEDULED == 'true'\) && github\.repository_id != 1491154942$/m);
  }
});

test('the manual migration starts only by hand, on main, in the protected environment, with no ref to choose', () => {
  const w = code('migrate.yml');
  assert.deepEqual(triggers(w), ['workflow_dispatch']);
  assert.ok(!/inputs\.|ref:\s*\$\{\{/.test(w), 'no input and no checkout of a chosen ref');
  for (const job of jobsOf(w)) {
    assert.match(job, /^ {4}if: github\.ref == 'refs\/heads\/main'$/m);
    assert.match(job, /^ {4}environment: production$/m);
  }
  assert.match(w, /^concurrency:\s*\n(?: {2}.*\n)*? {2}cancel-in-progress: false/m, 'a running migration is never cancelled halfway');
});

test('the block generator step outlasts the longest time budget the run accepts, so the run reports before the step is killed', () => {
  const step = /^ {6}- name: Generate workout blocks\n((?: {8}.*\n)+)/m.exec(code('generate-workout.yml'))?.[1] ?? '';
  assert.match(step, /^ {8}id: run$/m, 'the generator step');
  const minutes = Number(/^ {8}timeout-minutes:\s*(\d+)\s*$/m.exec(step)?.[1]);
  assert.ok(minutes > MAX_TIME_BUDGET_MINUTES, `step timeout-minutes (${minutes}) must be above MAX_TIME_BUDGET_MINUTES (${MAX_TIME_BUDGET_MINUTES}, coach/config.ts)`);
});

test('the block run has a daily schedule and a frequent one; only the frequent one sets NEW_ONLY (a typo would make it a full run every half hour) and it runs only with COACH_FIRST_BLOCK_RUN', () => {
  const w = code('generate-workout.yml');
  const crons = [...w.matchAll(/^ {4}- cron: "([^"]+)"/gm)].map((m) => String(m[1]));
  assert.equal(crons.length, 2, 'the daily run and the new-only run');
  // The daily cron fires once a day: one minute, one hour, every day.
  const daily = crons.filter((c) => /^\d+ \d+ \* \* \*$/.test(c));
  assert.equal(daily.length, 1, `one daily schedule (${crons.join(', ')})`);
  const frequent = crons.find((c) => c !== daily[0]);
  const named = /^ {6}NEW_ONLY: \$\{\{ github\.event\.schedule == '([^']+)' \}\}/m.exec(w)?.[1];
  assert.equal(named, frequent, 'NEW_ONLY names the frequent schedule, never the daily one');
  assert.match(w, /^ {10}elif \[ "\$NEW_ONLY" = "true" \]; then\n {12}args\+=\(--new-only\)$/m);
  const cond = /^ {4}if:\s*(.+)$/m.exec(jobsOf(w)[0] ?? '')?.[1] ?? '';
  assert.ok(cond.endsWith(` && (github.event.schedule != '${frequent}' || vars.COACH_FIRST_BLOCK_RUN == 'true')`), `the job if gates the frequent schedule on COACH_FIRST_BLOCK_RUN: ${cond}`);
});

test("the block run's alert step runs whatever the generator did, hands its outcome and the alert file to scripts/ci/coach-alert.ts, and files with gh alone when the script cannot run", () => {
  const steps = code('generate-workout.yml').split(/^ {6}- /m);
  const alert = steps.filter((s) => s.includes('scripts/ci/coach-alert.ts'));
  assert.equal(alert.length, 1, 'one step runs the alert script');
  const step = alert[0] ?? '';
  assert.match(step, /^ {8}if: always\(\)$/m, 'it runs after a failed or timed-out generator');
  assert.match(step, /^ {10}RUN_OUTCOME: \$\{\{ steps\.run\.outcome \}\}$/m);
  assert.match(step, /node scripts\/ci\/coach-alert\.ts "\$RUNNER_TEMP\/run-alert\.json" /, 'the file the generator writes with --alert-file');
  assert.ok(existsSync(join(DIR, '..', '..', 'scripts', 'ci', 'coach-alert.ts')));

  // Run the step's shell as GitHub does (bash -eo pipefail) with a fake node and gh on the PATH.
  const script = (/^ {8}run: \|\n((?: {10}.*\n?)+)/m.exec(step)?.[1] ?? '').replace(/^ {10}/gm, '');
  assert.ok(script, 'the step runs a shell script');
  const tmp = mkdtempSync(join(tmpdir(), 'alert-step-'));
  try {
    const bin = join(tmp, 'bin');
    mkdirSync(bin);
    // FAKE_NODE=ran: the script reached its end (writes the done-file, its 3rd argument) and exits FAKE_EXIT; else it could not run.
    writeFileSync(join(bin, 'node'), '#!/bin/bash\nif [ "$FAKE_NODE" = ran ]; then echo "$FAKE_EXIT" > "$3"; exit "$FAKE_EXIT"; fi\necho SyntaxError >&2\nexit 1\n', { mode: 0o755 });
    writeFileSync(join(bin, 'gh'), '#!/bin/bash\necho "$*" >> "$GH_LOG"\nif [ "$1 $2" = "issue list" ]; then echo "$FAKE_EXISTING"; fi\n', { mode: 0o755 });
    const cases: { name: string; env: Record<string, string>; exitCode: number; gh: RegExp[]; fallback: boolean }[] = [
      { name: 'no script, full run, no issue', env: {}, exitCode: 1, gh: [/^issue list /, /^label create coach-run /, /^issue create --label coach-run .*generator outcome: skipped/], fallback: true },
      { name: 'no script, full run, open issue', env: { FAKE_EXISTING: '7' }, exitCode: 1, gh: [/^issue list /, /^issue comment 7 --body The alert step could not run/], fallback: true },
      { name: 'no script, manual run, no issue', env: { DRY_RUN: 'true' }, exitCode: 1, gh: [/^issue list /], fallback: true },
      { name: 'no script, new-only run, no issue', env: { NEW_ONLY: 'true' }, exitCode: 1, gh: [/^issue list /], fallback: true },
      { name: 'the script ran and could not file', env: { FAKE_NODE: 'ran', FAKE_EXIT: '1' }, exitCode: 1, gh: [], fallback: false },
      { name: 'the script ran and filed', env: { FAKE_NODE: 'ran', FAKE_EXIT: '0' }, exitCode: 0, gh: [], fallback: false },
    ];
    for (const [i, c] of cases.entries()) {
      const dir = join(tmp, String(i));
      mkdirSync(dir);
      const env = {
        PATH: `${bin}:${process.env.PATH}`,
        RUNNER_TEMP: dir,
        GITHUB_STEP_SUMMARY: join(dir, 'summary.md'),
        GH_LOG: join(dir, 'gh.log'),
        RUN_OUTCOME: 'skipped',
        FAKE_EXISTING: '',
        ...c.env,
      };
      const run = spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', script], { cwd: dir, env, encoding: 'utf8' });
      assert.equal(run.status, c.exitCode, `${c.name}: ${run.stderr}`);
      const calls = existsSync(env.GH_LOG) ? readFileSync(env.GH_LOG, 'utf8').trim().split('\n') : [];
      assert.equal(calls.length, c.gh.length, `${c.name}: ${calls.join(' | ')}`);
      c.gh.forEach((re, n) => {
        assert.match(calls[n] ?? '', re, c.name);
      });
      const summary = existsSync(env.GITHUB_STEP_SUMMARY) ? readFileSync(env.GITHUB_STEP_SUMMARY, 'utf8') : '';
      assert.equal(summary.includes('### Alert step could not run'), c.fallback, `${c.name}: the summary line`);
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('the Netlify production build migrates only after the frontend built, with --yes', () => {
  const command = /^\s*command = "([^"]+)"/m.exec(readFileSync(join(DIR, '..', '..', 'netlify.toml'), 'utf8'))?.[1] ?? '';
  const steps = command.split('&&').map((s) => s.trim());
  const migrate = steps.indexOf('npm run migrate -- --yes');
  const build = steps.findIndex((s) => s.startsWith('npm run build'));
  assert.ok(build >= 0 && migrate > build, `"${command}" must build the frontend, and stop on its failure, before it migrates (with --yes)`);
});

test('the backup never writes the dump in the clear: pg_dump is piped into age with the public key, in the backup environment, with the certificate verified', () => {
  const w = code('backup.yml');
  for (const job of jobsOf(w)) assert.match(job, /^ {4}environment: backup$/m);
  assert.match(w, /set -euo pipefail/, 'a failed pg_dump fails the step');
  assert.match(w, /pg_dump [^\n]*\\\n(?:[^\n]*\\\n)*?\s*\| age --recipient "\$BACKUP_AGE_PUBLIC_KEY"/, 'the dump goes down a pipe that ends in age');
  assert.ok(!/pg_dump[^\n]*(--file|-f |>)/.test(w), 'pg_dump writes to the pipe, not to a file');
  assert.ok(!/AGE-SECRET-KEY|age-keygen|--decrypt|--identity/.test(w), 'the private key never appears in the workflow');
  assert.match(w, /PGSSLMODE=verify-full/);
  assert.ok(!/PGSSLMODE=(disable|allow|prefer|require|verify-ca)\b/.test(w), 'no weaker TLS mode, even as a fallback');
  assert.match(w, /PGSSLROOTCERT="\$GITHUB_WORKSPACE\/lib\/db\/supabase-root-2021-ca\.pem"/, 'verifies against the bundled Supabase root by default');
  assert.match(w, /\*sslmode=\*\)/, 'refuses a URL that carries its own TLS mode, which would override the verification');
});

test("doctor's backup freshness window is the one smoke.yml's backup-check applies", () => {
  const days = /if \[ "\$age_days" -le (\d+) \]/.exec(code('smoke.yml'))?.[1];
  assert.equal(Number(days), BACKUP_FRESHNESS_DAYS, 'BACKUP_FRESHNESS_DAYS in scripts/doctor.ts');
});

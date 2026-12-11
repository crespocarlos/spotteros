// The workflow files are code that holds secrets. These checks guard what a wrong edit would turn into a leak or
// a lost database, and nothing else: what runs is pinned, no job reads a secret it was not given on purpose, the
// scheduled jobs stay off in a fork, the migration and the backup keep their safety properties, the block run's
// alert reaches its tested script whatever the generator did. Step names,
// inputs and the wording of scripts are not checked here; `actionlint` (the CI job) checks the syntax.
// Text checks: no YAML parser is a direct dependency.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { MAX_TIME_BUDGET_MINUTES } from '../coach/config.ts';
import { WORKFLOW_NEEDS } from './doctor.ts';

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
  assert.deepEqual(scheduled, ['backup.yml', 'generate-workout.yml', 'smoke.yml'], 'the workflows that run on a schedule');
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

test("the block run's alert step runs whatever the generator did and hands its outcome and the alert file to scripts/ci/coach-alert.ts", () => {
  const steps = code('generate-workout.yml').split(/^ {6}- /m);
  const alert = steps.filter((s) => s.includes('scripts/ci/coach-alert.ts'));
  assert.equal(alert.length, 1, 'one step runs the alert script');
  const step = alert[0] ?? '';
  assert.match(step, /^ {8}if: always\(\)$/m, 'it runs after a failed or timed-out generator');
  assert.match(step, /^ {10}RUN_OUTCOME: \$\{\{ steps\.run\.outcome \}\}$/m);
  assert.match(step, /run: node scripts\/ci\/coach-alert\.ts "\$RUNNER_TEMP\/run-alert\.json"$/m, 'the file the generator writes with --alert-file');
  assert.ok(existsSync(join(DIR, '..', '..', 'scripts', 'ci', 'coach-alert.ts')));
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

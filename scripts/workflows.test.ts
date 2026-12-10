// The workflow files are code that holds secrets: pin what they run, bound how long they run, and keep the
// promises the runbooks make (the block run alerts and times out, the backup never writes plaintext, the
// migration waits for an approval). Text checks: no YAML parser is a dependency.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const DIR = join(import.meta.dirname, '..', '.github', 'workflows');
const files = readdirSync(DIR).filter((f) => f.endsWith('.yml'));
const read = (name: string): string => readFileSync(join(DIR, name), 'utf8');
/** The text without comment lines, so a promise in a comment does not satisfy a check. */
const code = (name: string): string =>
  read(name)
    .split('\n')
    .filter((l) => !l.trim().startsWith('#'))
    .join('\n');

test('every action is pinned to a full commit SHA with its version in a comment, and every job has a timeout', () => {
  for (const f of files) {
    for (const m of code(f).matchAll(/^\s*-?\s*uses:\s*(\S+)(.*)$/gm)) {
      assert.match(String(m[1]), /@[0-9a-f]{40}$/, `${f}: ${m[1]} must be pinned by SHA`);
      assert.match(String(m[2]), /#\s*v\d/, `${f}: ${m[1]} needs its version in a comment`);
    }
    const jobs = (code(f).split(/^jobs:\s*$/m)[1] ?? '').match(/^ {2}[a-z][\w-]*:\s*$/gm) ?? [];
    const timeouts = code(f).match(/^\s+timeout-minutes:\s*\d+/gm) ?? [];
    assert.ok(jobs.length > 0 && timeouts.length >= jobs.length, `${f}: every job needs timeout-minutes`);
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

test('the block run times out the generator step at 30 minutes (the job at 45, so the issue steps still run), takes a person id and may write issues', () => {
  const w = code('generate-workout.yml');
  assert.match(w, /id: run\s*\n\s+continue-on-error: true\s*\n\s+timeout-minutes: 30/);
  assert.match(w, /generate:\s*\n\s+runs-on: ubuntu-latest\s*\n\s+timeout-minutes: 45/);
  assert.match(w, /workflow_dispatch:[\s\S]*inputs:[\s\S]*\n {6}user:/);
  assert.match(w, /permissions:\s*\n\s+contents: read\s*\n\s+issues: write/);
  assert.match(w, /--summary-file .*--alert-file/);
  assert.match(w, /--user "\$PERSON"/);
  assert.match(w, /--all-expired/);
});

test('the block run takes an enrich_only input, passed through the environment as --enrich-only, and such a run never edits or closes the issue', () => {
  const w = code('generate-workout.yml');
  assert.match(w, /workflow_dispatch:[\s\S]*inputs:[\s\S]*\n {6}enrich_only:\s*\n[\s\S]*?type: boolean/);
  assert.match(w, /ENRICH_ONLY: \$\{\{ inputs\.enrich_only \}\}[\s\S]*if \[ "\$ENRICH_ONLY" = "true" \]; then args\+=\(--enrich-only\); fi/);
  assert.match(w, /elif \[ "\$ENRICH_ONLY" != "true" \]; then\s*\n\s+args\+=\(--all-expired\)/, 'an enrich-only run is not an all-expired run');
  assert.match(w, /if \[ -n "\$PERSON" \] \|\| \[ "\$DRY_RUN" = "true" \] \|\| \[ "\$ENRICH_ONLY" = "true" \]; then manual=true; fi/);
  // Both steps that read it get it from their own env.
  assert.equal((w.match(/ENRICH_ONLY: \$\{\{ inputs\.enrich_only \}\}/g) ?? []).length, 2);
});

test('the issue steps: alert on any outcome but success without an alert file, notify with a comment when the reasons change, close only a clean full run on an issue over 3 days old, never edit or close from a dry or one-person run', () => {
  const w = code('generate-workout.yml');
  assert.match(w, /elif \[ "\$RUN_OUTCOME" != "success" \]; then\s*\n\s+alert=true/, 'no alert file and no success is an alert');
  assert.match(w, /gh issue create/);
  assert.match(w, /gh issue edit/);
  assert.match(w, /gh issue comment "\$existing" --body-file/);
  assert.match(w, /<!-- reasons:\$reasons -->/, 'the reason set is kept in the body to see a change');
  assert.match(w, /manual run:/);
  // the close branch needs a parsed file, a full run, a success, an existing issue and an age
  const close = /elif \[ "\$parsed" = "true" \] && \[ "\$manual" = "false" \] && \[ "\$RUN_OUTCOME" = "success" \] && \[ -n "\$existing" \]; then[\s\S]*?-ge 3[\s\S]*?gh issue close/.exec(w);
  assert.ok(close, 'the close conditions');
  // edit and close are unreachable from a manual run: the manual branch only comments
  const manual = /if \[ "\$manual" = "true" \]; then([\s\S]*?)\n\s+else\n/.exec(w)?.[1] ?? '';
  assert.ok(/gh issue comment/.test(manual) && !/gh issue (edit|close|create)/.test(manual));
  assert.match(w, /\$\{GITHUB_SERVER_URL\}\/\$\{GITHUB_REPOSITORY\}\/blob\/main\/docs\/runbooks\/model-down\.md/);
});

test('the manual migration runs node db/migrate.ts from a manual dispatch on main only, serialised, in a protected environment, with no ref input', () => {
  const w = code('migrate.yml');
  assert.match(w, /^on:\s*\n\s+workflow_dispatch:\s*\n(?!\s+inputs:)/m, 'no inputs at all, so no ref to choose');
  assert.ok(!/inputs\.ref|ref:\s*\$\{\{/.test(w), 'no checkout of a chosen ref');
  assert.ok(!/schedule:|push:|pull_request/.test(w));
  assert.match(w, /migrate:\s*\n\s+if: github\.ref == 'refs\/heads\/main'/);
  assert.match(w, /concurrency:\s*\n\s+group: migrate-database\s*\n\s+cancel-in-progress: false/);
  assert.match(w, /environment: production/);
  assert.match(w, /run: node db\/migrate\.ts/);
  assert.match(w, /DATABASE_URL_DIRECT: \$\{\{ secrets\.DATABASE_URL_DIRECT \}\}/);
  assert.match(w, /DATABASE_CA: \$\{\{ secrets\.DATABASE_CA \}\}/);
});

test('the Netlify production build still migrates before it builds the frontend', () => {
  const toml = readFileSync(join(DIR, '..', '..', 'netlify.toml'), 'utf8');
  assert.match(toml, /command = "npm ci && npm run migrate && npm run build -w frontend"/);
});

test('the weekly backup streams pg_dump through a structure check into age with a public key, keeps 30 days, never writes the dump itself, and lives in the backup environment', () => {
  const w = code('backup.yml');
  assert.match(w, /cron: "[^"]+ \* \* 0"|cron: "[^"]+ \* \* [1-7]"/);
  assert.match(w, /set -euo pipefail/);
  assert.match(w, /environment: backup/);
  assert.match(w, /pg_dump [^\n]*"\$BACKUP_DATABASE_URL"\s*\\\n\s*\| tee "\$fifo"\s*\\\n\s*\| age --recipient "\$BACKUP_AGE_PUBLIC_KEY" --output "\$out"/);
  assert.match(w, /pg_restore --list > "\$toc"/);
  assert.match(w, /TABLE DATA public \$table/);
  assert.match(w, /for table in sessions allowed_users/);
  assert.match(w, /retention-days: 30/);
  assert.match(w, /age1\*\)/, 'refuses a key that is not an age public key');
  assert.match(w, /\*sslmode=\*\)/, 'refuses a URL that carries its own TLS mode');
  assert.match(w, /PGSSLMODE=verify-full/);
  assert.ok(!/pg_dump[^\n]*(--file|-f |>)/.test(w), 'pg_dump writes to the pipe, not to a file');
  assert.ok(!/AGE-SECRET-KEY|age-keygen/.test(w), 'the private key never appears in the workflow');
  assert.match(w, /BACKUP_AGE_PUBLIC_KEY: \$\{\{ secrets\.BACKUP_AGE_PUBLIC_KEY \}\}/);
});

test('the smoke check runs daily, by hand and on repository_dispatch, never cancels a run, with only the public URL and key; a weekly job checks the newest backup', () => {
  const w = code('smoke.yml');
  assert.match(w, /schedule:\s*\n\s+- cron:/);
  assert.match(w, /workflow_dispatch:/);
  assert.match(w, /repository_dispatch:\s*\n\s+types: \[deploy\]/);
  assert.match(w, /cancel-in-progress: false/);
  assert.match(w, /node scripts\/smoke\.ts/);
  assert.match(w, /VITE_SUPABASE_URL: \$\{\{ secrets\.VITE_SUPABASE_URL \}\}/);
  assert.match(w, /VITE_SUPABASE_ANON_KEY: \$\{\{ secrets\.VITE_SUPABASE_ANON_KEY \}\}/);
  assert.ok(!/DATABASE_URL|ANTHROPIC/.test(w), 'no database or model secret');
  // The check counts the artifacts backup.yml uploads.
  assert.match(code('backup.yml'), /name: db-backup-\$\{\{ steps\.dump\.outputs\.stamp \}\}/);
  assert.match(w, /backup-check:[\s\S]*actions: read[\s\S]*startswith\("db-backup-"\)/);
  assert.match(w, /\[ "\$age_days" -le 10 \]/);
});

test('every job of the four scheduled workflows is gated on ENABLE_SCHEDULED for the schedule trigger only, and a manual dispatch still exists', () => {
  const gate = "github.event_name != 'schedule' || vars.ENABLE_SCHEDULED == 'true'";
  for (const f of ['generate-workout.yml', 'smoke.yml', 'backup.yml', 'videos.yml']) {
    const w = code(f);
    assert.match(w, /^ {2}workflow_dispatch:/m, `${f}: a manual dispatch must stay`);
    const jobs = (w.split(/^jobs:\s*$/m)[1] ?? '').split(/^ {2}(?=[a-z][\w-]*:\s*$)/m).filter((b) => /^[a-z][\w-]*:/.test(b));
    assert.ok(jobs.length > 0, `${f}: no jobs found`);
    for (const job of jobs) {
      const name = job.split(':')[0];
      const cond = /^ {4}if:\s*(.+)$/m.exec(job)?.[1] ?? '';
      // The gate is the whole condition, or the first operand of an `&&` (so it cannot be switched off by an `||` branch).
      assert.ok(cond === gate || cond.startsWith(`(${gate}) && `), `${f}: job ${name} needs the ENABLE_SCHEDULED gate`);
    }
  }
});

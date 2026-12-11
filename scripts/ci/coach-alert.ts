#!/usr/bin/env node
/**
 * The last word of generate-workout.yml: opens, updates or closes the one `coach-run` issue from the run's alert
 * file (`{ alert, title, reasons, body }`, written by coach/run/alerts.ts).
 *
 *   node scripts/ci/coach-alert.ts <alert-file> [<done-file>]
 *
 * The done-file is written last, once the outcome is reported. The workflow step reads its absence as "the script
 * could not run" (no checkout, no Node that runs .ts, a crash) and falls back to a plain `gh` issue of its own.
 *
 * Environment: RUN_OUTCOME (the generator step's outcome), PERSON, DRY_RUN, ENRICH_ONLY (the dispatch inputs),
 * NEW_ONLY ('true' for the frequent new-people schedule), GITHUB_STEP_SUMMARY, GITHUB_SERVER_URL, GITHUB_REPOSITORY,
 * GITHUB_RUN_ID; `gh` reads GH_TOKEN and GH_REPO.
 *
 * Rules:
 *  - a missing or unreadable alert file after a generator that did not succeed is itself an alert (`nofile`);
 *  - a full, real run (no person, no dry run, not enrich-only, not new-only) opens, edits and closes the issue; any
 *    other run (called manual here) never edits or closes it, it may only comment "manual run:" on an open one;
 *  - every edit stamps `<!-- last-alert:<ISO> -->`; when the SET of reasons changes, a comment follows the edit
 *    (GitHub notifies for a comment, not for an edit), only once the edit landed;
 *  - the issue closes after a full run that succeeded and whose own report says alert:false, once the last alert is
 *    more than 3 days old (the stamp, else the issue's creation for an issue older than the stamp);
 *  - when GitHub refuses, the alert goes to the job summary and a warning annotation instead ("Issues unavailable" when
 *    the refusal says Issues are off, else "GitHub refused"), and the step fails, so the run is red; with no alert, it
 *    is a warning only.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { ALERT_TITLE } from '../../coach/run/alerts.ts';

const LABEL = 'coach-run';
const CLOSE_AFTER_MS = 3 * 86_400_000;
const GH_TIMEOUT_MS = 60_000;
const LAST_ALERT = /<!-- last-alert:(\S+) -->/;

export type GhOut = { ok: true; stdout: string } | { ok: false; message: string };
/** Runs `gh <args>` with `stdin` as its standard input. Injected, so a test feeds canned answers and never reaches GitHub. */
export type GhRun = (args: string[], stdin?: string) => GhOut;

export interface StepInput {
  /** The alert file's text; null when it is missing or empty. */
  alertFile: string | null;
  runOutcome: string;
  /** A dry, one-person, enrich-only or new-only run. */
  manual: boolean;
  runUrl: string;
  runbookUrl: string;
  now: Date;
}

interface StepResult {
  exitCode: 0 | 1;
  /** Markdown for the job summary ('' for none). */
  summary: string;
  /** Lines for the log, workflow commands (`::warning::`) included. */
  log: string[];
}

interface Alert {
  /** The file parsed and carried a boolean `alert`. */
  parsed: boolean;
  alert: boolean;
  title: string;
  body: string;
  /** The first 12 hex of the sha256 of the sorted `kind:person` list, or `nofile` / `none`. */
  reasons: string;
}

interface OpenIssue {
  number: number;
  body: string;
  createdAt: string;
}

/** The same digest the shell step computed (`jq -r ... | sha256sum | cut -c1-12`), so an open issue keeps its marker. */
const reasonsDigest = (reasons: unknown): string => {
  const list = Array.isArray(reasons) ? reasons.map((r: { kind?: unknown; person?: unknown }) => `${String(r?.kind)}:${String(r?.person)}`).sort() : [];
  return createHash('sha256')
    .update(`${list.join(',')}\n`)
    .digest('hex')
    .slice(0, 12);
};

function readAlert(input: StepInput): Alert {
  let data: { alert?: unknown; title?: unknown; body?: unknown; reasons?: unknown } | null = null;
  try {
    data = input.alertFile === null ? null : JSON.parse(input.alertFile);
  } catch {
    data = null;
  }
  if (data && typeof data.alert === 'boolean') {
    return {
      parsed: true,
      alert: data.alert,
      title: typeof data.title === 'string' && data.title ? data.title : ALERT_TITLE,
      body: typeof data.body === 'string' ? data.body : '',
      reasons: reasonsDigest(data.reasons),
    };
  }
  if (input.runOutcome !== 'success') {
    const body = `The training block run stopped before it could write its report (run ${input.runUrl}, outcome: ${input.runOutcome}).\n\nOpen the run to read the log. ${input.runbookUrl} has the steps.`;
    return { parsed: false, alert: true, title: ALERT_TITLE, body, reasons: 'nofile' };
  }
  return { parsed: false, alert: false, title: ALERT_TITLE, body: '', reasons: 'none' };
}

/** When the last full run reported an alert: the body's stamp, else (an issue from before the stamp) its creation. */
function lastAlertAt(issue: { body: string; createdAt: string }): number | null {
  const stamped = Date.parse(LAST_ALERT.exec(issue.body)?.[1] ?? '');
  if (!Number.isNaN(stamped)) return stamped;
  const created = Date.parse(issue.createdAt);
  return Number.isNaN(created) ? null : created;
}

/** A workflow command's message: `%`, CR and LF escaped, so text can never start a command of its own. */
const escapeCommand = (text: string): string => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');

/** gh's own refusal (`the 'o/r' repository has disabled issues`) and the REST one (`Issues are disabled for this repo`). */
const ISSUES_OFF = /has disabled issues|issues are disabled/i;

function notFiled(alert: Alert, message: string): StepResult {
  const why = message.replaceAll('`', "'");
  const issuesOff = ISSUES_OFF.test(why);
  // Only a refusal that says Issues are off is called that; anything else (token, rate limit, outage) is named as it came.
  const cause = issuesOff ? 'Issues unavailable' : 'GitHub refused';
  if (!alert.alert) {
    return {
      exitCode: 0,
      summary: '',
      log: [`::warning::alert issue not checked: ${cause} (${escapeCommand(why)}). The run found nothing to report; an open ${LABEL} issue stays as it is.`],
    };
  }
  const fix = issuesOff
    ? 'Issues are switched off on this repository, so this alert is shown only here and the run is marked failed. Switch Issues on: Settings, General, Features (npm run doctor checks it).'
    : 'This alert is shown only here and the run is marked failed. Open the log of this step for the refusal.';
  const summary = [`### Alert not filed: ${cause}`, '', `The ${LABEL} issue could not be written (${why}). ${fix}`, '', `**${alert.title}**`, '', alert.body, ''].join('\n');
  return { exitCode: 1, summary, log: [`::warning::alert not filed: ${cause} (${escapeCommand(why)}). ${escapeCommand(`${alert.title}\n\n${alert.body}`)}`] };
}

function parseIssues(stdout: string): OpenIssue | null | 'unreadable' {
  try {
    const list: unknown = JSON.parse(stdout);
    if (!Array.isArray(list)) return 'unreadable';
    const first = list[0] as Partial<OpenIssue> | undefined;
    if (!first) return null;
    if (typeof first.number !== 'number') return 'unreadable';
    return { number: first.number, body: typeof first.body === 'string' ? first.body : '', createdAt: typeof first.createdAt === 'string' ? first.createdAt : '' };
  } catch {
    return 'unreadable';
  }
}

export function fileAlert(input: StepInput, gh: GhRun): StepResult {
  const alert = readAlert(input);
  const mayClose = !alert.alert && alert.parsed && !input.manual && input.runOutcome === 'success';
  if (!alert.alert && !mayClose) return { exitCode: 0, summary: '', log: ['no alert, and this run may not close the issue'] };

  const listed = gh(['issue', 'list', '--label', LABEL, '--state', 'open', '--json', 'number,body,createdAt']);
  if (!listed.ok) return notFiled(alert, listed.message);
  const issue = parseIssues(listed.stdout);
  if (issue === 'unreadable') return notFiled(alert, 'gh issue list gave an answer that is not a list of issues');

  if (!alert.alert) {
    if (!issue) return { exitCode: 0, summary: '', log: ['no alert and no open issue'] };
    const last = lastAlertAt(issue);
    if (last === null || input.now.getTime() - last < CLOSE_AFTER_MS) {
      return { exitCode: 0, summary: '', log: [`no alert; #${issue.number} stays open: its last alert (${last === null ? 'unknown' : new Date(last).toISOString()}) is less than 3 days old`] };
    }
    const closed = gh(['issue', 'close', String(issue.number), '--comment', 'The latest full run found nothing to look at.']);
    if (!closed.ok) return { exitCode: 0, summary: '', log: [`::warning::the ${LABEL} issue #${issue.number} could not be closed (${escapeCommand(closed.message)})`] };
    return { exitCode: 0, summary: '', log: [`closed #${issue.number}`] };
  }

  if (input.manual) {
    if (!issue) return { exitCode: 0, summary: '', log: ['manual run: an alert, and no open issue to comment on'] };
    const said = gh(
      ['issue', 'comment', String(issue.number), '--body-file', '-'],
      `manual run: a dry, one-person, enrich-only or new-people-only run found this (it does not change the issue above).\n\n${alert.body}\n`,
    );
    return said.ok ? { exitCode: 0, summary: '', log: [`commented on #${issue.number} (manual run)`] } : notFiled(alert, said.message);
  }

  const reasonsMarker = `<!-- reasons:${alert.reasons} -->`;
  const body = `${alert.body}\n\n${reasonsMarker}\n<!-- last-alert:${input.now.toISOString()} -->\n`;
  if (!issue) {
    // Fails when the label exists, which is fine: a label that is truly missing makes the create below fail.
    gh(['label', 'create', LABEL, '--description', 'The training block run needs attention', '--color', 'D93F0B']);
    const created = gh(['issue', 'create', '--label', LABEL, '--title', alert.title, '--body-file', '-'], body);
    return created.ok ? { exitCode: 0, summary: '', log: [`opened ${created.stdout.trim()}`] } : notFiled(alert, created.message);
  }
  // Edit first: the comment follows only an edit that landed, so a refused edit cannot repeat "reasons changed" on every run.
  const edited = gh(['issue', 'edit', String(issue.number), '--title', alert.title, '--body-file', '-'], body);
  if (!edited.ok) return notFiled(alert, edited.message);
  const log = [`updated #${issue.number}`];
  if (!issue.body.includes(reasonsMarker)) {
    const said = gh(['issue', 'comment', String(issue.number), '--body-file', '-'], `The reasons changed in the latest run:\n\n${alert.body}\n`);
    if (!said.ok) return notFiled(alert, said.message);
    log.push(`commented on #${issue.number}: the reasons changed`);
  }
  return { exitCode: 0, summary: '', log };
}

/** The real `gh`. A failure exits non-zero with its message on stderr, which is captured here. */
const ghCli: GhRun = (args, stdin) => {
  try {
    const stdout = execFileSync('gh', args, { encoding: 'utf8', input: stdin ?? '', stdio: ['pipe', 'pipe', 'pipe'], timeout: GH_TIMEOUT_MS, env: { ...process.env, GH_PROMPT_DISABLED: '1' } });
    return { ok: true, stdout };
  } catch (error) {
    const { code, stderr } = error as { code?: string; stderr?: string };
    if (code === 'ENOENT') return { ok: false, message: 'gh (the GitHub CLI) is not installed' };
    if (code === 'ETIMEDOUT') return { ok: false, message: `gh ${args[0]} ${args[1]} took longer than ${GH_TIMEOUT_MS / 1000} s` };
    const line = (stderr ?? '').trim().split('\n')[0] || (error as Error).message;
    return { ok: false, message: `gh ${args[0]} ${args[1]} failed: ${line.slice(0, 200)}` };
  }
};

function readText(path: string): string | null {
  try {
    const text = readFileSync(path, 'utf8');
    return text.length > 0 ? text : null;
  } catch (error) {
    if ((error as { code?: string }).code === 'ENOENT') return null;
    throw error;
  }
}

function main(): void {
  const [path, done] = process.argv.slice(2);
  if (!path) {
    console.error('usage: node scripts/ci/coach-alert.ts <alert-file> [<done-file>]');
    process.exit(2);
  }
  const env = process.env;
  const site = `${env.GITHUB_SERVER_URL ?? 'https://github.com'}/${env.GITHUB_REPOSITORY ?? ''}`;
  const result = fileAlert(
    {
      alertFile: readText(path),
      runOutcome: env.RUN_OUTCOME ?? '',
      manual: Boolean(env.PERSON) || env.DRY_RUN === 'true' || env.ENRICH_ONLY === 'true' || env.NEW_ONLY === 'true',
      runUrl: `${site}/actions/runs/${env.GITHUB_RUN_ID ?? ''}`,
      runbookUrl: `${site}/blob/main/docs/runbooks/model-down.md`,
      now: new Date(),
    },
    ghCli,
  );
  for (const line of result.log) console.log(line);
  if (result.summary) {
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `\n${result.summary}`);
    else console.log(result.summary);
  }
  // Last: the step's shell fallback files the alert itself when this file is missing (the script did not run or crashed).
  if (done) writeFileSync(done, `${result.exitCode}\n`);
  process.exitCode = result.exitCode;
}

if (import.meta.main) main();

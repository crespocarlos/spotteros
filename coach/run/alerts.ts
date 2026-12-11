import { shortId } from '../../lib/identity/resolve.ts';
import { REQUEST_URGENT_AFTER_DAYS } from '../config.ts';
import { isTimeZone } from '../dates.ts';
import type { Db } from '../types.ts';
import type { Summary } from './batch.ts';

/**
 * What the block run tells the owner: a markdown summary for the job page and a JSON alert payload
 * for the workflow step that opens or updates ONE GitHub issue. Everything printed here may end up in a
 * public issue, so nothing person-derived goes in except the short id: no emails, no names, and text that
 * comes from a database error or from the model (a failure reason, a fallback reason) is cleaned first
 * (`clean`): no backticks, no `@` (a mention would notify a stranger), no links or tags, no newlines,
 * and a length cap.
 */

type AlertKind = 'failed' | 'skipped' | 'deferred' | 'fallback' | 'no_schedule' | 'bad_zone' | 'not_enriched' | 'run_failed';

interface AlertReason {
  kind: AlertKind;
  /** A short id (`shortId`), or '' for a failure of the whole run. */
  person: string;
  /** Cleaned text: what happened. */
  detail: string;
  /** Informational only: listed in the issue when there is one, but it does not make the issue appear by itself. */
  info?: boolean;
}

export interface AlertPayload {
  /** True when the issue should exist: any reason below. */
  alert: boolean;
  title: string;
  reasons: AlertReason[];
  /** The issue body, markdown, already cleaned. */
  body: string;
  counts: { saved: number; skipped: number; failed: number; deferred: number; fallback: number; noSchedule: number };
  dryRun: boolean;
}

export const ALERT_TITLE = 'Training block run needs attention';
const MAX_DETAIL = 240;
const MAX_REASONS = 50;
const KIND_WORDS: Record<AlertKind, string> = {
  failed: 'failed: no block was saved',
  skipped: 'skipped: no block was saved this run',
  deferred: 'was deferred to the next run: the time budget ran out before them',
  fallback: 'got a fallback plan (the model did not deliver)',
  no_schedule: 'is onboarded but has no schedule',
  bad_zone: 'has a stored time zone this server does not know (their days are counted in UTC)',
  not_enriched: 'has a live schedule that was not enriched (no swaps for it until it is)',
  run_failed: 'the run itself failed',
};

/** GitHub's own run URL (built from its environment): only plain path characters, so nothing else can ride in it. */
const RUN_URL = /^https:\/\/[A-Za-z0-9.-]+\/[A-Za-z0-9._/-]+$/;
const EMAIL = /[^\s@<>()[\]]+@[^\s@<>()[\]]+/g;

/** Text from a third party or a person made safe for a public issue; `max` characters at most. */
export function clean(value: unknown, max = MAX_DETAIL): string {
  const text = String(value ?? '')
    .replace(EMAIL, 'address removed')
    .replace(/https?:\/\/\S+/gi, 'link removed')
    // GitHub autolinks `www.` text and bare `host.tld/path`: neither may survive.
    .replace(/\bwww\.\S+/gi, 'link removed')
    .replace(/\b[a-z0-9-]+(?:\.[a-z0-9-]+)+\/\S*/gi, 'link removed')
    // Control and format characters (newlines, tabs, zero-width and bidi overrides) become spaces; the markup characters go.
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .replace(/[`@<>[\]|\\*#~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  // Cut by code points, never inside a surrogate pair.
  const points = Array.from(text);
  return points.length > max
    ? `${points
        .slice(0, max - 1)
        .join('')
        .trimEnd()}…`
    : text;
}

/** A person as it may appear in the issue: the 8 hex characters of a short id, nothing else. */
export const cleanPerson = (person: unknown): string =>
  String(person ?? '')
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '')
    .slice(0, 8);

/** Short ids of people who are onboarded, not removed and bound to an account but have no schedule, minus `except` (short ids). */
export async function onboardedWithoutSchedule(db: Db, except: readonly string[] = []): Promise<string[]> {
  const result = await db.query(
    `SELECT au.id FROM allowed_users au
     JOIN preferences p ON au.user_id = p.user_id
     LEFT JOIN schedules s ON au.user_id = s.user_id
     WHERE au.removed_at IS NULL AND au.user_id IS NOT NULL AND p.onboarding_complete = 1 AND s.user_id IS NULL
     ORDER BY au.id`,
  );
  return result.rows.map((r) => shortId(r.id)).filter((person) => !except.includes(person));
}

/** Short ids of people (not removed) whose stored time zone is set and not a zone the runtime knows: their days fall back to UTC without a trace. */
export async function unknownZones(db: Db): Promise<string[]> {
  const result = await db.query(
    `SELECT au.id, p.timezone FROM allowed_users au JOIN preferences p ON au.user_id = p.user_id
     WHERE au.removed_at IS NULL AND au.user_id IS NOT NULL AND p.timezone IS NOT NULL ORDER BY au.id`,
  );
  return (result.rows as { id: unknown; timezone: unknown }[]).filter((r) => !isTimeZone(r.timezone)).map((r) => shortId(r.id));
}

export interface AlertContext {
  /** Short ids from `onboardedWithoutSchedule` (a person who got a block this run is not one). */
  noSchedule?: readonly string[];
  /** The URL of the run, for the issue (GitHub's own text, not the person's). */
  runUrl?: string | undefined;
  /** The run died before it had a summary: why. */
  runError?: string | undefined;
  /** Short ids whose stored time zone `isTimeZone` rejects (from `unknownZones`). */
  badZones?: readonly string[];
  /** The full https URL of docs/runbooks/model-down.md in the repository, for the issue (GitHub's own text). */
  runbookUrl?: string | undefined;
  /** The run planned without a model on purpose (`--fallback-only` or `COACH_FALLBACK_ONLY=true`): the summary says so. */
  fallbackOnly?: boolean;
}

/** The reasons to alert, in the order the owner reads them. */
function alertReasons(summary: Summary | null, ctx: AlertContext = {}): AlertReason[] {
  const reasons: AlertReason[] = [];
  if (ctx.runError !== undefined) reasons.push({ kind: 'run_failed', person: '', detail: clean(ctx.runError) });
  for (const f of summary?.failed ?? []) reasons.push({ kind: 'failed', person: cleanPerson(f.person), detail: clean(f.reason) });
  // A person kept on the live block because the model was down is "usually nothing": it alerts only when that block ends within 2 days, or the person's request for a new block is older than `REQUEST_URGENT_AFTER_DAYS` (`urgent`).
  for (const s of summary?.skipped ?? []) reasons.push({ kind: 'skipped', person: cleanPerson(s.person), detail: clean(s.reason), ...(s.urgent === false ? { info: true } : {}) });
  // A first deferral is informational: the block runs past today and the next run takes them first. A person whose
  // block ends today or earlier (or who has none) was due on the previous daily run too and is still waiting: that alerts.
  // A person who asked for a new block keeps their current one meanwhile: that alerts only once the request is old.
  for (const d of summary?.deferred ?? []) {
    const person = cleanPerson(d.person);
    if (d.requested && d.urgent) {
      reasons.push({ kind: 'deferred', person, detail: `they asked for a new block more than ${REQUEST_URGENT_AFTER_DAYS} days ago, or their block has ended, and they are still waiting` });
    } else if (d.requested) {
      reasons.push({ kind: 'deferred', person, detail: 'they asked for a new block and keep their current one meanwhile; the next run takes them first', info: true });
    } else if (d.urgent) {
      reasons.push({ kind: 'deferred', person, detail: 'their block ends today or earlier, or they have none: they were already due on the previous run' });
    } else {
      reasons.push({ kind: 'deferred', person, detail: 'their block runs past today; the next run takes them first', info: true });
    }
  }
  // A run with --fallback-only asked for the fallback; only a model run that fell back is a problem.
  for (const b of summary?.saved ?? []) {
    if (b.mode === 'model' && b.fallbackUsed) reasons.push({ kind: 'fallback', person: cleanPerson(b.person), detail: clean(b.fallbackReason ?? 'no reason given') });
  }
  for (const person of ctx.noSchedule ?? []) reasons.push({ kind: 'no_schedule', person: cleanPerson(person), detail: 'finished onboarding and still has no block' });
  for (const person of ctx.badZones ?? []) reasons.push({ kind: 'bad_zone', person: cleanPerson(person), detail: 'ask them to open the app again, or clear preferences.timezone' });
  // A schedule enrichment refused or failed on stays without swaps; person '' is the step itself failing before anyone.
  for (const e of summary?.enrichSkipped ?? []) reasons.push({ kind: 'not_enriched', person: cleanPerson(e.person), detail: e.person ? `${e.status}: ${clean(e.reason)}` : clean(e.reason) });
  return reasons;
}

function line(r: AlertReason): string {
  if (r.kind === 'run_failed') return `- ${KIND_WORDS.run_failed}: ${r.detail}`;
  if (r.kind === 'not_enriched' && !r.person) return `- the enrichment of live schedules did not run: ${r.detail}`;
  return `- ${r.person || 'someone'} ${KIND_WORDS[r.kind]}: ${r.detail}`;
}

/** The alert for the workflow: whether to open or update the issue, and what it says. */
export function buildAlert(summary: Summary | null, ctx: AlertContext = {}): AlertPayload {
  const reasons = alertReasons(summary, ctx);
  const counts = {
    saved: summary?.saved.length ?? 0,
    skipped: summary?.skipped.length ?? 0,
    failed: summary?.failed.length ?? 0,
    deferred: summary?.deferred.length ?? 0,
    fallback: reasons.filter((r) => r.kind === 'fallback').length,
    noSchedule: reasons.filter((r) => r.kind === 'no_schedule').length,
  };
  const shown = reasons.slice(0, MAX_REASONS);
  const body = [
    `The training block run${summary?.dryRun ? ' (a dry run, nothing was saved)' : ''} found ${reasons.length} thing${reasons.length === 1 ? '' : 's'} to look at.`,
    '',
    ...shown.map(line),
    ...(reasons.length > shown.length ? [`- and ${reasons.length - shown.length} more (see the run)`] : []),
    '',
    `Saved: ${counts.saved}. Skipped: ${counts.skipped}. Failed: ${counts.failed}.${counts.deferred > 0 ? ` Deferred: ${counts.deferred}.` : ''}`,
    ...(ctx.runUrl && RUN_URL.test(ctx.runUrl) ? ['', `Run: ${ctx.runUrl}`] : []),
    '',
    `What to do: ${ctx.runbookUrl && RUN_URL.test(ctx.runbookUrl) ? ctx.runbookUrl : 'docs/runbooks/model-down.md'} has the steps for a failed or skipped person and for the model being down. This issue is updated by every full run that still has a problem; a clean full run closes it once it is 3 days old.`,
  ].join('\n');
  return { alert: reasons.some((r) => !r.info), title: ALERT_TITLE, reasons, body, counts, dryRun: summary?.dryRun ?? false };
}

const usd = (v: number | null): string => (v === null ? 'unknown' : `$${v.toFixed(4)}`);

/** The markdown for the job summary page: one table of what was saved, then everything that needs a look. */
export function renderSummary(summary: Summary | null, ctx: AlertContext = {}): string {
  const out: string[] = [`## Training block run${summary?.dryRun ? ' (dry run: nothing saved)' : ''}`, ''];
  if (ctx.fallbackOnly) {
    out.push(
      '> [!WARNING]',
      '> No model: fallback-only (`COACH_FALLBACK_ONLY` or `--fallback-only`). Every block comes from the deterministic planner, with no day briefs, no block note and no reading of notes. To use a model, set the `COACH_API_KEY` secret and remove `COACH_FALLBACK_ONLY`.',
      '',
    );
  }
  if (!summary) {
    out.push('The run stopped before it had a summary.', '');
  } else {
    out.push(`${summary.saved.length} ${summary.dryRun ? 'would be saved' : 'saved'}, ${summary.skipped.length} skipped, ${summary.failed.length} failed.`, '');
    if (summary.deferred.length > 0) {
      out.push(`Deferred to the next run (time budget): ${summary.deferred.length}: ${summary.deferred.map((d) => cleanPerson(d.person)).join(', ')}.`, '');
    }
    if (summary.saved.length > 0) {
      out.push('| Person | Block | Phase | From | To | Plan | Tokens in/out | Cost |', '| --- | --- | --- | --- | --- | --- | --- | --- |');
      for (const b of summary.saved) {
        const plan = b.mode === 'fallback-only' ? 'fallback (asked for)' : b.fallbackUsed ? 'fallback (model did not deliver)' : 'model';
        out.push(
          `| ${cleanPerson(b.person)} | ${b.blockNumber} | ${clean(b.phase, 20)} | ${clean(b.from_date, 10)} | ${clean(b.to_date, 10)} | ${plan} | ${b.inputTokens}/${b.outputTokens} | ${usd(b.estimatedUsd)} |`,
        );
      }
      out.push('');
    }
    const u = summary.usage;
    out.push(`Model use: ${u.inputTokens} input and ${u.outputTokens} output tokens, about ${usd(u.estimatedUsd)} (an estimate; your model provider has the bill).`, '');
    // Enrichment is listed here; a refused or failed one is also a reason under "Needs attention".
    const { enriched, enrichSkipped } = summary;
    if (enriched.length > 0 || enrichSkipped.length > 0) {
      out.push(`### Live schedules enriched${summary.dryRun ? ' (dry run: nothing written)' : ''}`, '');
      for (const e of enriched) {
        const missing = e.unresolved;
        out.push(
          `- ${cleanPerson(e.person)}: ${clean(e.title, 40)}${e.insertedBlock ? ', a legacy block row added' : ''}${missing > 0 ? `; ${missing} name${missing === 1 ? '' : 's'} without an id` : ''}`,
        );
      }
      for (const e of enrichSkipped) out.push(`- ${cleanPerson(e.person) || 'everyone'}: not enriched (${e.status}): ${clean(e.reason, 200)}`);
      out.push('');
    }
  }
  const reasons = alertReasons(summary, ctx);
  if (reasons.length > 0) out.push('### Needs attention', '', ...reasons.map(line), '');
  else out.push('Nothing needs attention.', '');
  return out.join('\n');
}

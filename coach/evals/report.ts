import { promptVersionFor } from '../config.ts';
import type { Generated } from './generate.ts';
import { caseLanguage, scheduleFor } from './generate.ts';
import type { RecordedModel } from './recordings.ts';
import type { Verdict } from './validators.ts';
import { VALIDATORS, validate } from './validators.ts';

export interface EvalRow {
  generated: Generated;
  verdicts: Record<string, Verdict>;
}

/** Score one generated block with every validator. */
export function evaluate(g: Generated): EvalRow {
  return {
    generated: g,
    verdicts: validate({
      profile: g.case.profile,
      skeleton: g.skeleton,
      plan: g.plan,
      schedule: g.schedule,
      bank: g.bank,
      history: g.history,
      candidates: g.candidates,
      excluded: g.case.excluded ?? [],
      preferences: g.preferences,
      // A profile that names its language is checked against the same block in English.
      ...(g.case.language !== undefined && g.case.language !== 'en' ? { translated: { language: g.case.language, english: scheduleFor(g, g.skeleton, g.plan, 'en').schedule } } : {}),
    }),
  };
}

export interface PassRate {
  passed: number;
  applicable: number;
}

export interface Rates {
  byValidator: Record<string, PassRate>;
  /** Every applicable check. */
  overall: PassRate;
  /** Checks against a standard written apart from the planner: the headline. */
  independent: PassRate;
  /** Consistency checks of logic the planner also uses. */
  shared: PassRate;
}

/** A whole percentage that reads 100 only when everything passed: rounded down, so one failure never shows as 100%. */
const percent = (passed: number, total: number): number => (total <= 0 ? 0 : Math.floor((100 * passed) / total));

const rate = (r: PassRate) => (r.applicable === 0 ? 'n/a' : `${r.passed}/${r.applicable} (${percent(r.passed, r.applicable)}%)`);

/** Pass counts per validator and overall, split into independent and shared checks; a validator that does not apply to a profile is left out of all of them. */
export function passRates(rows: readonly EvalRow[]): Rates {
  const byValidator: Record<string, PassRate> = {};
  const overall: PassRate = { passed: 0, applicable: 0 };
  const independent: PassRate = { passed: 0, applicable: 0 };
  const shared: PassRate = { passed: 0, applicable: 0 };
  for (const v of VALIDATORS) {
    const r: PassRate = { passed: 0, applicable: 0 };
    for (const row of rows) {
      const verdict = row.verdicts[v.id];
      if (!verdict?.applicable) continue;
      r.applicable += 1;
      if (verdict.pass) r.passed += 1;
    }
    byValidator[v.id] = r;
    overall.passed += r.passed;
    overall.applicable += r.applicable;
    const side = v.independence === 'independent' ? independent : shared;
    side.passed += r.passed;
    side.applicable += r.applicable;
  }
  return { byValidator, overall, independent, shared };
}

const cell = (v: Verdict | undefined) => (!v?.applicable ? '-' : v.pass ? 'ok' : 'FAIL');

/** The column title of a validator: shared (consistency) checks carry a dagger. */
const columnOf = (v: (typeof VALIDATORS)[number]) => (v.independence === 'shared' ? `${v.id}†` : v.id);

/** The profile by validator table, with a pass-rate row, as Markdown. `label` names the headline cell of the last row. */
function renderTable(rows: readonly EvalRow[], label: string): string {
  const head = `| profile | ${VALIDATORS.map(columnOf).join(' | ')} | failed |`;
  const sep = `|${Array.from({ length: VALIDATORS.length + 2 }, () => '---').join('|')}|`;
  const body = rows.map((r) => {
    const failed = Object.values(r.verdicts).filter((v) => v.applicable && !v.pass).length;
    return `| ${r.generated.case.name} | ${VALIDATORS.map((v) => cell(r.verdicts[v.id])).join(' | ')} | ${failed} |`;
  });
  const { byValidator, independent } = passRates(rows);
  // A validator that applies to no profile of the table has no rate: `n/a`, never 0%.
  const column = (r: PassRate | undefined) => (!r || r.applicable === 0 ? 'n/a' : `${percent(r.passed, r.applicable)}%`);
  const headline = independent.applicable === 0 ? 'n/a' : `${percent(independent.passed, independent.applicable)}%`;
  const total = `| **pass rate** | ${VALIDATORS.map((v) => column(byValidator[v.id])).join(' | ')} | **${headline} ${label}** |`;
  return [head, sep, ...body, total].join('\n');
}

/** The failing checks of every profile, a few lines each. */
function renderFailures(rows: readonly EvalRow[], perCheck = 4): string {
  const out: string[] = [];
  for (const r of rows) {
    const failing = VALIDATORS.filter((v) => r.verdicts[v.id]?.applicable && !r.verdicts[v.id]?.pass);
    if (failing.length === 0) continue;
    out.push(`### ${r.generated.case.name}`, '');
    for (const v of failing) {
      const f = r.verdicts[v.id]?.failures ?? [];
      out.push(`- **${v.id}**: ${f.slice(0, perCheck).join('; ')}${f.length > perCheck ? `; and ${f.length - perCheck} more` : ''}`);
    }
    out.push('');
  }
  return out.length > 0 ? out.join('\n') : 'No failures.\n';
}

function renderValidatorLegend(): string {
  const line = (v: (typeof VALIDATORS)[number]) => `- \`${v.id}\`: ${v.title}`;
  return [
    '**Independent** (judged against a standard written apart from the planner: `coach/evals/standards.ts`, the app parser, the exercise bank). These make the headline.',
    '',
    ...VALIDATORS.filter((v) => v.independence === 'independent').map(line),
    '',
    '**Consistency checks of shared logic** (marked † in the tables: the planner uses the same bands, muscle credit, logging kind or novelty rule, so a pass shows the plan agrees with itself, not that it is right).',
    '',
    ...VALIDATORS.filter((v) => v.independence === 'shared').map(line),
  ].join('\n');
}

export interface RecordedSummary {
  /** Recorded plans replayed. */
  plans: number;
  /** Plans that are not stale: the base of the fallback rate and the validator counts. */
  scored: number;
  /** Fallbacks among the scored plans. */
  fallbacks: number;
  /** Profiles whose replay no longer asks what was recorded (prompt version, user message, or more calls than recorded). */
  staleProfiles: string[];
  /** Attempts beyond the first, summed over the plans, as recorded. */
  retries: number;
  plansRetried: number;
  inputTokensPerPlan: number;
  outputTokensPerPlan: number;
  usdPerPlan: number;
  usdTotal: number;
  dates: string[];
  promptVersions: string[];
  /** Hard-validator failures on the scored plans, per validator that failed at least once. */
  validatorFailures: Record<string, number>;
}

const mean = (xs: number[]) => (xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length);
const unique = (xs: string[]) => [...new Set(xs)].sort();

/**
 * The per-model numbers of the report: the replayed outcome for fallback and validators (stale plans left out), the
 * recorded figures for attempts, tokens and cost (every plan: they were spent).
 */
export function summarizeRecorded(m: RecordedModel): RecordedSummary {
  const recs = m.entries.map((e) => e.recording);
  const scored = m.entries.filter((e) => !e.stale);
  const validatorFailures: Record<string, number> = {};
  for (const v of VALIDATORS) {
    const n = scored.filter((e) => e.row.verdicts[v.id]?.applicable && !e.row.verdicts[v.id]?.pass).length;
    if (n > 0) validatorFailures[v.id] = n;
  }
  return {
    plans: m.entries.length,
    scored: scored.length,
    fallbacks: scored.filter((e) => e.fallbackUsed).length,
    staleProfiles: m.entries.filter((e) => e.stale).map((e) => e.recording.profile),
    retries: recs.reduce((n, r) => n + Math.max(0, r.attempts - 1), 0),
    plansRetried: recs.filter((r) => r.attempts > 1).length,
    inputTokensPerPlan: mean(recs.map((r) => r.usage.inputTokens)),
    outputTokensPerPlan: mean(recs.map((r) => r.usage.outputTokens)),
    usdPerPlan: mean(recs.map((r) => r.costUsd)),
    usdTotal: recs.reduce((n, r) => n + r.costUsd, 0),
    dates: unique(recs.map((r) => r.recordedAt)),
    promptVersions: unique(recs.map((r) => r.promptVersion)),
    validatorFailures,
  };
}

const RECORD_COMMAND =
  '`npm run coach:eval -- --record --yes-spend --max-usd <n> [--case <name>]` (spends money: `COACH_API_KEY` set in the shell; run it without `--yes-spend` first to see the estimate, and set a cap above the printed worst case)';

/** The section of real recordings: one part per provider and model, or one line when there is none. */
function renderRecorded(models: readonly RecordedModel[]): string[] {
  const out = ['## Model path: recorded REAL runs (not in the headline)', ''];
  if (models.length === 0) return [...out, `No real recording yet: record one with ${RECORD_COMMAND}.`, ''];
  out.push(
    'Real model answers saved in `coach/evals/recorded/<provider>/<model>/` and replayed through `generateBlock` with a fake client that returns each recorded call in order: no network. Fallbacks and validator failures are what the current code makes of those answers; attempts, tokens and cost are as recorded. Each profile is recorded once, so the numbers are a sample, not a quality score: compare models only across repeated recordings.',
    '',
  );
  for (const m of models) {
    const s = summarizeRecorded(m);
    const dates = s.dates.length > 1 ? `${s.dates[0]} to ${s.dates[s.dates.length - 1]}` : (s.dates[0] ?? 'n/a');
    out.push(`### ${m.provider} / ${m.model}`, '');
    // Each profile is asked in its own language (`caseLanguage`), so the current version is per profile.
    const current = unique(m.entries.map((e) => promptVersionFor(caseLanguage(e.row.generated.case))));
    out.push(`Recorded ${dates} with prompt ${s.promptVersions.join(', ')}; the current prompt is ${current.join(', ') || 'n/a'}.`, '');
    if (s.staleProfiles.length > 0)
      out.push(
        `**Stale, left out of the fallback rate and the validator counts** (the replay no longer asks what was recorded: another prompt version or message, or more calls than recorded): ${s.staleProfiles.join(', ')}. Record them again with ${RECORD_COMMAND}.`,
        '',
      );
    const failures = Object.entries(s.validatorFailures);
    out.push(
      '| measure | value |',
      '|---|---|',
      `| plans | ${s.plans} (${s.scored} scored) |`,
      `| fell back to the planner | ${s.fallbacks}/${s.scored} (${percent(s.fallbacks, s.scored)}%) |`,
      `| retries (attempts beyond the first) | ${s.retries}, in ${s.plansRetried} plan${s.plansRetried === 1 ? '' : 's'} |`,
      `| tokens per plan, in / out (mean) | ${Math.round(s.inputTokensPerPlan)} / ${Math.round(s.outputTokensPerPlan)} |`,
      `| USD per plan (mean) | $${s.usdPerPlan.toFixed(4)} |`,
      `| USD total | $${s.usdTotal.toFixed(4)} |`,
      `| hard-validator failures | ${failures.length === 0 ? 'none' : failures.map(([id, n]) => `${id} ${n}`).join(', ')} |`,
      '',
    );
    const fellBack = m.entries.filter((e) => e.fallbackUsed && !e.stale);
    for (const e of fellBack) out.push(`- ${e.recording.profile}: fell back (${e.fallbackReason}).`);
    if (m.orphans.length > 0) out.push(`- Not replayed, no eval profile of that name: ${m.orphans.join(', ')}.`);
    if (fellBack.length > 0 || m.orphans.length > 0) out.push('');
  }
  return out;
}

export interface ReportParts {
  rows: readonly EvalRow[];
  modelRows: readonly EvalRow[];
  modelNotes: string[];
  recorded: readonly RecordedModel[];
}

/** The whole `report.md`. Deterministic: no dates, so a re-run with no change leaves the file as it was. */
export function renderReport({ rows, modelRows, modelNotes, recorded }: ReportParts): string {
  const { overall, independent, shared } = passRates(rows);
  const parts = [
    '# Coach eval report',
    '',
    'Generated by `npm run coach:eval` (offline: no model call, no database). Each profile in `coach/evals/profiles/` gets a block from the deterministic planner (the `--fallback-only` path) and every hard validator in `coach/evals/validators.ts` scores it. `ok` passed, `FAIL` failed, `-` does not apply to the profile.',
    '',
    `**Headline, independent checks: ${rate(independent)}.** Consistency checks of shared logic: ${rate(shared)}. All together: ${rate(overall)}. ${rows.length} profiles, ${VALIDATORS.length} validators (${VALIDATORS.filter((v) => v.independence === 'independent').length} independent).`,
    '',
    '## Deterministic planner',
    '',
    renderTable(rows, 'independent'),
    '',
    '## Validators',
    '',
    renderValidatorLegend(),
    '',
    '## Failures',
    '',
    renderFailures(rows),
    '## Model path: SIMULATED answers, plumbing only (not in the headline)',
    '',
    ...modelNotes,
    '',
  ];
  if (modelRows.length > 0) parts.push(renderTable(modelRows, 'independent, simulated: not counted'), '');
  parts.push(...renderRecorded(recorded));
  return parts.join('\n');
}

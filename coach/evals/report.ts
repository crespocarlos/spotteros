import type { Generated } from './generate.ts';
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

export interface ReportParts {
  rows: readonly EvalRow[];
  modelRows: readonly EvalRow[];
  modelNotes: string[];
}

/** The whole `report.md`. Deterministic: no dates, so a re-run with no change leaves the file as it was. */
export function renderReport({ rows, modelRows, modelNotes }: ReportParts): string {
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
  return parts.join('\n');
}

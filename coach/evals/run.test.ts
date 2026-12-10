import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadCases } from './cases.ts';
import { generateCase } from './generate.ts';
import { evaluate, passRates, renderReport } from './report.ts';
import { modelRows, parseArgs } from './run.ts';
import { VALIDATORS } from './validators.ts';

const REPORT = fileURLToPath(new URL('./report.md', import.meta.url));
const generated = loadCases().map((c) => generateCase(c));
const rows = generated.map(evaluate);

test('the run is deterministic: two generations of a profile are the same block', () => {
  const c = loadCases().find((x) => x.priorBlocks > 0);
  assert.ok(c);
  assert.deepEqual(generateCase(c).schedule, generateCase(c).schedule);
});

test('the independent checks pass for every profile except the time estimate the planner under-counts, which is named', () => {
  const independent = VALIDATORS.filter((v) => v.independence === 'independent').map((v) => v.id);
  const { byValidator } = passRates(rows);
  for (const id of independent) {
    const r = byValidator[id];
    assert.ok(r && r.applicable > 0, id);
    const failing = rows.filter((x) => x.verdicts[id]?.applicable && !x.verdicts[id]?.pass).map((x) => x.generated.case.name);
    // time_budget: an estimate made again from reps, rest and set-up puts a 45-minute fat loss day about a minute over its +10% limit
    // (the planner counts 40 s a set whatever the reps). Pinned so a new failure, or a fix, shows up here.
    const known = id === 'time_budget' ? ['intermediate-fatloss-3to4d-gym-flex'] : [];
    assert.deepEqual(failing, known, id);
  }
});

test('the checks that depend on what the equipment and the session length allow stay above a floor', () => {
  // What is left is bodyweight-only profiles with no pulling exercise in the bank, 30-minute sessions that cannot hold the bands,
  // and isolation exercises capped at three or four sets: see docs/coach-quality.md. A drop below these means the planner got worse.
  const { byValidator, independent, shared } = passRates(rows);
  const pct = (id: string) => (100 * (byValidator[id]?.passed ?? 0)) / Math.max(1, byValidator[id]?.applicable ?? 1);
  assert.ok(pct('volume') >= 45, `volume ${pct('volume')}`);
  assert.ok(pct('frequency') >= 75, `frequency ${pct('frequency')}`);
  assert.ok(pct('push_pull') >= 80, `push_pull ${pct('push_pull')}`);
  assert.ok((100 * independent.passed) / independent.applicable >= 98, 'independent pass rate');
  assert.ok((100 * shared.passed) / shared.applicable >= 75, 'shared pass rate');
});

test('a profile that can reach every band does: the gym profiles are inside volume, frequency and push-pull', () => {
  for (const name of [
    'advanced-hypertrophy-6d-gym-90min',
    'ledger-adapt-4d',
    'new-person-no-history-3d',
    'returning-from-break-3d',
    'returning-from-break-4wk-away-4d',
    'intermediate-powerbuilding-5d-gym',
  ]) {
    const r = rows.find((x) => x.generated.case.name === name);
    assert.ok(r, name);
    for (const id of ['volume', 'frequency', 'push_pull']) assert.equal(r.verdicts[id]?.pass, true, `${name} ${id}: ${r.verdicts[id]?.failures}`);
  }
});

test('the 30-minute strength profile shows what a short session cannot do: it says so and misses bands', () => {
  const r = rows.find((x) => x.generated.case.name === 'intermediate-strength-3d-gym-30min');
  assert.ok(r);
  assert.equal(r.verdicts.volume?.pass, false);
  assert.ok(
    r.generated.schedule.adaptations?.some((a) => a.code === 'shorter_sessions_limit'),
    'the block tells the person',
  );
});

test('the committed report.md is the one this code produces, so it cannot go stale', async () => {
  const m = await modelRows(generated);
  const fresh = renderReport({ rows, modelRows: m.rows, modelNotes: m.notes });
  assert.equal(readFileSync(REPORT, 'utf8'), fresh, 'run `npm run coach:eval` and commit coach/evals/report.md');
});

test('the numbers in docs/coach-quality.md are the ones in the report: profile count, independent and shared pass counts', () => {
  const doc = readFileSync(fileURLToPath(new URL('../../docs/coach-quality.md', import.meta.url)), 'utf8');
  const { independent, shared, overall } = passRates(rows);
  assert.ok(doc.includes(`${loadCases().length} profiles`), `the doc should say "${loadCases().length} profiles"`);
  assert.ok(doc.includes(`${independent.passed}/${independent.applicable}`), `the doc should say ${independent.passed}/${independent.applicable} (independent)`);
  assert.ok(doc.includes(`${shared.passed}/${shared.applicable}`), `the doc should say ${shared.passed}/${shared.applicable} (shared)`);
  assert.ok(doc.includes(`${overall.passed}/${overall.applicable}`), `the doc should say ${overall.passed}/${overall.applicable} (all)`);
  assert.ok(doc.includes(`${VALIDATORS.length} validators`));
});

test('the model-path table is marked simulated and kept out of the headline', async () => {
  const m = await modelRows(generated);
  const report = renderReport({ rows, modelRows: m.rows, modelNotes: m.notes });
  assert.match(report, /## Model path: SIMULATED answers, plumbing only \(not in the headline\)/);
  const { independent, shared } = passRates(rows);
  assert.ok(report.includes(`**Headline, independent checks: ${independent.passed}/${independent.applicable}`));
  assert.ok(report.includes(`Consistency checks of shared logic: ${shared.passed}/${shared.applicable}`));
});

test('the report has one row per profile, a column per validator and a pass-rate row', () => {
  const report = renderReport({ rows, modelRows: [], modelNotes: ['none'] });
  const head = report.split('\n').find((l) => l.startsWith('| profile'));
  assert.ok(head);
  for (const v of VALIDATORS) assert.ok(head.includes(v.id), v.id);
  for (const r of rows) assert.ok(report.includes(`| ${r.generated.case.name} |`));
  assert.match(report, /\*\*pass rate\*\*/);
  assert.doesNotMatch(report, /\d{4}-\d{2}-\d{2}/, 'no dates: the report only changes when the planner does');
});

test('a validator that applies to no profile of a table reads n/a in the pass-rate row, never 0%', () => {
  // One row whose verdicts all say "does not apply": every column and the headline have nothing to rate.
  const first = rows[0] as (typeof rows)[number];
  const none = { ...first, verdicts: Object.fromEntries(VALIDATORS.map((v) => [v.id, { applicable: false, pass: true, failures: [] }])) } as typeof first;
  const report = renderReport({ rows: [none], modelRows: [], modelNotes: ['none'] });
  const total = report.split('\n').find((l) => l.startsWith('| **pass rate**')) ?? '';
  assert.equal(total.split('|').filter((c) => c.trim() === 'n/a').length, VALIDATORS.length, total);
  assert.doesNotMatch(total, /\b0%/);
});

test('recorded answers replay through the real generate loop; one the planner no longer accepts is named, not hidden', async () => {
  const m = await modelRows(generated);
  assert.ok(m.rows.length > 0);
  assert.match(m.notes.join('\n'), /simulated/);
  const dropped = m.notes.filter((n) => n.includes('was not accepted'));
  assert.ok(dropped.length <= 5, `${dropped.length} recorded answers are stale: ${dropped.join('; ')}`);
  for (const r of m.rows) assert.equal(r.verdicts.equipment?.pass, true);
});

test('options: an offline run needs no flag; the live ones only parse together with --judge', () => {
  const o = parseArgs([], '/tmp/r.md');
  assert.equal(o.judge, false);
  assert.equal(o.yesSpend, false);
  assert.equal(o.maxUsd, 2);
  assert.equal(o.out, '/tmp/r.md');
  assert.throws(() => parseArgs(['--yes-spend'], ''), /only make sense with --judge/);
  assert.throws(() => parseArgs(['--model', 'x'], ''), /only make sense with --judge/);
  assert.throws(() => parseArgs(['--prompt-a', 'a.md', '--prompt-b', 'b.md'], ''), /only make sense with --judge/);
  assert.throws(() => parseArgs(['--judge', '--prompt-a', 'a.md'], ''), /go together/);
  assert.throws(() => parseArgs(['--judge', '--max-usd', '0'], ''), /positive/);
  assert.throws(() => parseArgs(['--judge', '--max-usd'], ''), /needs a value/);
  assert.throws(() => parseArgs(['--bogus'], ''), /unknown argument/);
  const live = parseArgs(['--judge', '--yes-spend', '--max-usd', '1.5', '--prompt-a', 'a.md', '--prompt-b', 'b.md', '--case', 'x'], '');
  assert.deepEqual([live.judge, live.yesSpend, live.maxUsd, live.promptA, live.promptB, live.caseName], [true, true, 1.5, 'a.md', 'b.md', 'x']);
});

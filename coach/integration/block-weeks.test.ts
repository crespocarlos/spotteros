import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { loadCases } from '../evals/cases.ts';
import { generateCase } from '../evals/generate.ts';
import { evaluate } from '../evals/report.ts';
import { systemPromptFor } from '../model/generate.ts';
import { buildUserMessage } from '../model/prompt.ts';
import { adaptReasons } from '../plan/adapt.ts';
import { buildSkeleton } from '../plan/skeleton.ts';

// A block of another length than four weeks, end to end: the planner, the schedule the app reads, the
// hard validators and the text the model is sent. The length is the `blockWeeks` argument that
// `buildForUser` reads from COACH_BLOCK_WEEKS.

const CASE = 'intermediate-hypertrophy-4d-gym-intensity';
const found = loadCases().find((c) => c.name === CASE);
assert.ok(found, `no eval profile ${CASE}`);

test('a 6-week block: the schedule runs 42 days, the week plan has 6 weeks with the last a deload, and every hard validator passes', () => {
  const g = generateCase(found, 6);
  assert.equal(g.schedule.from_date, '2026-01-05');
  assert.equal(g.schedule.to_date, '2026-02-15', '42 days, both ends inclusive');
  assert.equal(g.schedule.week_plan?.length, 6);
  assert.deepEqual(g.schedule.deload_weeks, [6]);
  assert.equal(g.skeleton.weeks.length, 6);

  const verdicts = evaluate(g).verdicts;
  const failed = Object.entries(verdicts)
    .filter(([, v]) => v.applicable && !v.pass)
    .map(([id, v]) => `${id}: ${v.failures.join('; ')}`);
  assert.deepEqual(failed, []);
});

test('the default length is untouched: no argument and 4 give the same block as before', () => {
  const plain = generateCase(found);
  assert.equal(plain.schedule.to_date, '2026-02-01');
  assert.equal(plain.schedule.week_plan?.length, 4);
  assert.deepEqual(plain.schedule.deload_weeks, [4]);
  assert.deepEqual(generateCase(found, 4).schedule, plain.schedule);
});

test('an early deload lightens the week before the last, and a 2-week block has no spare week to lighten', () => {
  const adjustments = { dropCandidates: [], forceRotate: [], earlyDeload: true };
  const bank = loadBank();
  const kinds = (blockWeeks: number) => buildSkeleton({ profile: found.profile, phase: 'volume', blockNumber: 3, bank, adjustments, blockWeeks }).weeks.map((w) => w.kind);
  assert.deepEqual(kinds(6), ['build', 'build', 'build', 'build', 'deload', 'deload']);
  assert.deepEqual(kinds(4), ['build', 'build', 'deload', 'deload']);
  assert.deepEqual(kinds(2), ['build', 'deload']);
  const text = adaptReasons({ ...adjustments, earlyDeload: true }, bank, { bonusDayDropped: false, extraSets: 0 }, [5, 6]).find((r) => r.code === 'early_deload')?.text;
  assert.match(text ?? '', /lighter week 5 as well as week 6/);
});

test('the model is told the real block length: the system prompt and the user message', () => {
  const system = readFileSync(new URL('../model/prompts/system.md', import.meta.url), 'utf8').trim();
  for (const phrase of ['four-week block', 'all four weeks']) {
    assert.ok(
      system.includes(phrase),
      `coach/model/prompts/system.md must keep the phrase "${phrase}": systemPromptFor rewrites it for other block lengths (LENGTH_PHRASES in coach/model/generate.ts)`,
    );
  }
  assert.equal(systemPromptFor(4, system, 'en'), system, 'four weeks sends the prompt file as it is');
  const six = systemPromptFor(6, system, 'en');
  assert.match(six, /six-week block/);
  assert.match(six, /all six weeks/);
  assert.doesNotMatch(six, /four-week|all four weeks/);
  assert.throws(() => systemPromptFor(6, 'a prompt that never states the length', 'en'), /no longer says/);

  const g = generateCase(found, 6);
  const message = JSON.parse(buildUserMessage({ skeleton: g.skeleton, candidates: g.candidates, profile: found.profile, facts: { lines: [] } })) as { block: { weeks: number; deload_week: number } };
  assert.equal(message.block.weeks, 6);
  assert.equal(message.block.deload_week, 6);
});

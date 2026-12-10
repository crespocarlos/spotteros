import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MODEL, MAX_ATTEMPTS } from '../config.ts';
import { legacyUserMessage } from '../fixtures/legacy/prompt-2.0.2/user-message.ts';
import { anthropicClient, type MessagesApi, type ModelClient, type ModelRequest } from '../model/llm.ts';
import { type Fetch, openaiCompatibleClient } from '../model/openai.ts';
import { buildUserMessage } from '../model/prompt.ts';
import { loadCases } from './cases.ts';
import { generateCase } from './generate.ts';
import { attemptsAllowed, CRITERIA, describeForJudge, dollars, estimateCost, judgeGate, makeJudge, PRICES, parseJudgeAnswer, priceOf, renderComparison, resolvePrompt, runJudge } from './judge.ts';
import { evaluate } from './report.ts';
import { parseArgs } from './run.ts';

const RUN = fileURLToPath(new URL('./run.ts', import.meta.url));
const generated = [generateCase(loadCases().find((c) => c.name === 'ledger-adapt-4d') ?? (loadCases()[0] as ReturnType<typeof loadCases>[number]))];
const KEY = { COACH_API_KEY: 'sk-test-not-real' };

test('the gate needs --judge, --yes-spend and a key in the environment, and never opens in CI or a test run', () => {
  const on = { judge: true, yesSpend: true };
  assert.equal(judgeGate(on, KEY).ok, true);
  assert.match(judgeGate({ judge: false, yesSpend: true }, KEY).reason, /--judge/);
  assert.match(judgeGate({ judge: true, yesSpend: false }, KEY).reason, /--yes-spend/);
  assert.equal(judgeGate(on, { ...KEY, COACH_PROVIDER: 'openai-compatible' }).ok, true);
  assert.equal(judgeGate(on, { ...KEY, COACH_PROVIDER: 'anthropic' }).ok, true);
  assert.match(judgeGate(on, {}).reason, /COACH_API_KEY must be set in the shell/);
  assert.match(judgeGate(on, { COACH_API_KEY: '   ' }).reason, /COACH_API_KEY/);
  assert.match(judgeGate(on, { ...KEY, CI: 'true' }).reason, /never runs in CI/);
  assert.match(judgeGate(on, { ...KEY, GITHUB_ACTIONS: 'true' }).reason, /never runs in CI/);
  assert.match(judgeGate(on, { ...KEY, NODE_TEST_CONTEXT: 'child-v8' }).reason, /inside a test/);
});

test('the real process environment of this test run is refused: tests cannot spend', () => {
  assert.equal(judgeGate({ judge: true, yesSpend: true }, { ...process.env, ...KEY }).ok, false);
});

test('prices: known models only, so an unknown one cannot make a free-looking estimate', () => {
  assert.deepEqual(priceOf('claude-sonnet-5-5'), PRICES['claude-sonnet-5-5']);
  assert.throws(() => priceOf('claude-unknown', {}), /no price known for claude-unknown/);
  assert.equal(dollars(1_000_000, 0, { input: 2, output: 10 }), 2);
  assert.equal(dollars(0, 1_000_000, { input: 2, output: 10 }), 10);
});

test('prices: an unlisted model is priced only from both owner variables, a listed one keeps its price, a bad value throws', () => {
  const both = { COACH_PRICE_INPUT_PER_MTOK: '0.5', COACH_PRICE_OUTPUT_PER_MTOK: '1.5' };
  assert.deepEqual(priceOf('my-local-model', both), { input: 0.5, output: 1.5 });
  assert.deepEqual(priceOf('claude-sonnet-5-5', both), PRICES['claude-sonnet-5-5'], 'a listed model ignores the variables');
  assert.throws(() => priceOf('my-local-model', { COACH_PRICE_INPUT_PER_MTOK: '0.5' }), /no price known for my-local-model/);
  assert.throws(() => priceOf('my-local-model', { ...both, COACH_PRICE_OUTPUT_PER_MTOK: 'free' }), /COACH_PRICE_OUTPUT_PER_MTOK must be a positive number/);
  assert.throws(() => priceOf('my-local-model', { ...both, COACH_PRICE_INPUT_PER_MTOK: '0' }), /COACH_PRICE_INPUT_PER_MTOK must be a positive number/);
  assert.throws(() => priceOf('my-local-model', { ...both, COACH_PRICE_INPUT_PER_MTOK: '-1' }), /positive number/);
  const e = estimateCost([{ inputText: 'x'.repeat(3000), typicalOutput: 500, maxOutput: 1500, model: 'my-local-model' }], both);
  assert.ok(Math.abs(e.typicalUsd - (1000 * 0.5 + 500 * 1.5) / 1e6) < 1e-12);
});

test('the judge runs through a ModelClient: a submit_scores call in, parsed scores and token cost out', async () => {
  const answer = { scores: Object.fromEntries(CRITERIA.map((k) => [k, { score: 4, justification: 'ok' }])), summary: 'fine' };
  const requests: ModelRequest[] = [];
  const client: ModelClient = {
    async createMessage(request) {
      requests.push(request);
      return { toolInput: answer, usage: { inputTokens: 1000, outputTokens: 200 }, stopReason: 'tool_use' };
    },
  };
  const cost = { inputTokens: 0, outputTokens: 0, usd: 0 };
  const judged = await makeJudge(client, 'some-model', 'RUBRIC', { input: 2, output: 10 }, cost)('the block');
  assert.equal(judged?.scores.safety.score, 4);
  assert.equal(judged?.summary, 'fine');
  assert.equal(requests[0]?.tool.name, 'submit_scores');
  assert.equal(requests[0]?.model, 'some-model');
  assert.equal(requests[0]?.system, 'RUBRIC');
  assert.deepEqual(cost, { inputTokens: 1000, outputTokens: 200, usd: (1000 * 2 + 200 * 10) / 1e6 });

  const bad = { ...answer, scores: { ...answer.scores, safety: { score: 9, justification: '' } } };
  const badClient: ModelClient = { createMessage: async () => ({ toolInput: bad, usage: { inputTokens: 1, outputTokens: 1 }, stopReason: null }) };
  assert.equal(await makeJudge(badClient, 'm', 'R', { input: 1, output: 1 }, { inputTokens: 0, outputTokens: 0, usd: 0 })('x'), null);
  const noCall: ModelClient = { createMessage: async () => ({ toolInput: null, usage: { inputTokens: 1, outputTokens: 1 }, stopReason: 'end_turn' }) };
  assert.equal(await makeJudge(noCall, 'm', 'R', { input: 1, output: 1 }, { inputTokens: 0, outputTokens: 0, usd: 0 })('x'), null);
});

test('both real clients hand back the tool call of the requested name, so a judge call is not lost to the block tool name', async () => {
  const tool = { name: 'submit_scores', description: 'd', input_schema: { type: 'object' } };
  const sdk = {
    messages: {
      create: async () =>
        ({ content: [{ type: 'tool_use', id: 't', name: 'submit_scores', input: { a: 1 } }], usage: { input_tokens: 3, output_tokens: 4 }, stop_reason: 'tool_use' }) as unknown as Awaited<
          ReturnType<MessagesApi['messages']['create']>
        >,
    },
  };
  const a = await anthropicClient({ apiKey: 'k', sdk, effort: null }).createMessage({ system: 's', messages: [{ role: 'user', content: 'u' }], tool, model: 'm' });
  assert.deepEqual(a.toolInput, { a: 1 });
  const fetchImpl: Fetch = async () => ({
    ok: true,
    status: 200,
    text: async () =>
      JSON.stringify({
        choices: [{ finish_reason: 'tool_calls', message: { tool_calls: [{ type: 'function', function: { name: 'submit_scores', arguments: '{"a":2}' } }] } }],
        usage: { prompt_tokens: 1, completion_tokens: 2 },
      }),
  });
  const o = await openaiCompatibleClient({ apiKey: 'k', baseUrl: 'http://x/v1', fetchImpl }).createMessage({ system: 's', messages: [{ role: 'user', content: 'u' }], tool, model: 'm' });
  assert.deepEqual(o.toolInput, { a: 2 });
});

test('a provider with no default model stops before any spend and names the flags', async () => {
  const env = { COACH_PROVIDER: 'openai-compatible', COACH_API_KEY: 'k', COACH_BASE_URL: 'http://localhost:1/v1' };
  const out = await captured(() => runJudge({ generated, rows: [], options: parseArgs(['--judge', '--yes-spend'], ''), env }));
  assert.equal(process.exitCode, 2);
  process.exitCode = 0;
  assert.match(out, /Not running: .*--judge-model.*--model.*COACH_MODEL/);
  assert.doesNotMatch(out, /Estimate for/);
  // With models given but no base URL, the provider's own setup problem stops it, after the estimate and before any client exists.
  const noUrl = await captured(() =>
    runJudge({
      generated,
      rows: [],
      options: parseArgs(['--judge', '--yes-spend', '--model', 'm', '--judge-model', 'm'], ''),
      env: { COACH_PROVIDER: 'openai-compatible', COACH_API_KEY: 'k', COACH_PRICE_INPUT_PER_MTOK: '1', COACH_PRICE_OUTPUT_PER_MTOK: '2' },
    }),
  );
  process.exitCode = 0;
  assert.match(noUrl, /Estimate for 1 profile/);
  assert.match(noUrl, /Not running: COACH_BASE_URL is required with COACH_PROVIDER=openai-compatible/);
});

test('the estimate counts three characters a token and prices the worst case at every output cap', () => {
  const e = estimateCost([{ inputText: 'x'.repeat(3000), typicalOutput: 500, maxOutput: 1500, model: 'claude-sonnet-5-5' }]);
  assert.equal(e.calls, 1);
  assert.equal(e.inputTokens, 1000);
  assert.equal(e.maxOutputTokens, 1500);
  assert.ok(Math.abs(e.typicalUsd - (1000 * 2 + 500 * 10) / 1e6) < 1e-12);
  assert.ok(Math.abs(e.worstCaseUsd - (1000 * 2 + 1500 * 10) / 1e6) < 1e-12);
  assert.ok(e.worstCaseUsd > e.typicalUsd);
});

test('a judge answer is accepted only with six whole scores from 1 to 5', () => {
  const full = { scores: Object.fromEntries(CRITERIA.map((k) => [k, { score: 4, justification: 'ok' }])), summary: 'fine' };
  assert.equal(parseJudgeAnswer(JSON.stringify(full))?.scores.safety.score, 4);
  assert.equal(parseJudgeAnswer('not json'), null);
  assert.equal(parseJudgeAnswer(JSON.stringify({ scores: { ...full.scores, safety: { score: 6, justification: '' } } })), null);
  assert.equal(parseJudgeAnswer(JSON.stringify({ scores: { ...full.scores, safety: { score: 3.5, justification: '' } } })), null);
  const missing = { ...full.scores } as Record<string, unknown>;
  delete missing.variety;
  assert.equal(parseJudgeAnswer(JSON.stringify({ scores: missing })), null);
});

test('the rubric names the six criteria and asks for the submit_scores tool', () => {
  const rubric = readFileSync(new URL('./rubric.md', import.meta.url), 'utf8');
  for (const k of CRITERIA) assert.ok(rubric.includes(k), k);
  assert.match(rubric, /1 to 5/);
  assert.match(rubric, /calling the `submit_scores` tool/);
  for (const word of ['specificity', 'progression', 'balance', 'time_realism', 'safety', 'variety']) assert.ok(CRITERIA.includes(word as (typeof CRITERIA)[number]));
});

test('the judge retries once after a 429, 500 or 529 or a missing tool call, and adds the cost of both calls', async () => {
  const answer = { scores: Object.fromEntries(CRITERIA.map((k) => [k, { score: 4, justification: 'ok' }])), summary: 'fine' };
  const usage = { inputTokens: 1000, outputTokens: 200 };
  const price = { input: 2, output: 10 };
  const run = async (steps: (number | null | 'ok')[]) => {
    let calls = 0;
    const client: ModelClient = {
      async createMessage() {
        const step = steps[calls++];
        if (typeof step === 'number') throw Object.assign(new Error('http'), { status: step });
        return { toolInput: step === 'ok' ? answer : null, usage, stopReason: null };
      },
    };
    const cost = { inputTokens: 0, outputTokens: 0, usd: 0 };
    const judged = await makeJudge(client, 'm', 'R', price, cost)('x');
    return { judged, calls, cost };
  };
  const throws429 = await run([429, 'ok']);
  assert.equal(throws429.judged?.summary, 'fine');
  assert.equal(throws429.calls, 2);
  const nullFirst = await run([null, 'ok']);
  assert.equal(nullFirst.judged?.summary, 'fine');
  assert.equal(nullFirst.calls, 2);
  assert.equal(nullFirst.cost.inputTokens, 2000, 'both calls are counted');
  assert.equal(nullFirst.cost.usd, (2 * (1000 * 2 + 200 * 10)) / 1e6);
  const twice = await run([null, null]);
  assert.equal(twice.judged, null);
  assert.equal(twice.calls, 2);
  const twice529 = await run([529, 500]);
  assert.equal(twice529.judged, null);
  assert.equal(twice529.calls, 2);
  await assert.rejects(run([400, 'ok']), /http/);
});

test('what the judge reads is the profile, the days with their exercises and prescriptions, the note and the adaptations', () => {
  const g = generated[0];
  assert.ok(g);
  const text = describeForJudge(g.case, g.schedule);
  assert.match(text, /Profile: intermediate lifter, goal hypertrophy, 4 days a week, 60-minute sessions/);
  assert.match(text, /Lighter weeks: 3, 4/);
  assert.match(text, /Day 1: Upper A \(about \d+ min\)/);
  assert.match(text, /- .+: \d+ \/ \d+ to \d+, rest \d+s, (weight_reps|reps|time)/);
  assert.ok(text.length < 6000, `${text.length} characters`);
});

test('the comparison table has a row per criterion, the validators, the attempts and the cost, and a delta for two variants', () => {
  const g = generated[0];
  assert.ok(g);
  const judged = new Map([[g.case.name, parseJudgeAnswer(JSON.stringify({ scores: Object.fromEntries(CRITERIA.map((k, i) => [k, { score: (i % 5) + 1, justification: '' }])), summary: '' }))]]);
  const v = (label: string, usd: number) => ({ label, rows: [evaluate(g)], judged, cost: { inputTokens: 1, outputTokens: 1, usd }, attempts: 3, fallbacks: 1 });
  const table = renderComparison([v('A', 0.5), v('B', 0.25)]);
  for (const k of CRITERIA) assert.ok(table.includes(`${k} (mean 1-5)`), k);
  assert.match(table, /hard validators passed/);
  assert.match(table, /\| cost \(USD\) \| 0\.5000 \| 0\.2500 \| -0\.2500 \|/);
  assert.match(table, /delta/);
  assert.doesNotMatch(renderComparison([v('only', 0)]), /delta/);
});

async function captured(fn: () => Promise<void>): Promise<string> {
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: unknown[]) => void lines.push(a.map(String).join(' '));
  try {
    await fn();
  } finally {
    console.log = log;
  }
  return lines.join('\n');
}

test('without --yes-spend the run prints the estimate and stops before any call', async () => {
  const options = parseArgs(['--judge'], '');
  const out = await captured(() => runJudge({ generated, rows: [], options, env: { ...KEY } }));
  process.exitCode = 0;
  assert.match(out, /Estimate for 1 profile/);
  assert.match(out, /worst case \$/);
  assert.match(out, /Not running: this run spends money: add --yes-spend/);
});

test('with --yes-spend but no key, or a worst case above the cap, it stops before any call', async () => {
  const noKey = await captured(() => runJudge({ generated, rows: [], options: parseArgs(['--judge', '--yes-spend'], ''), env: {} }));
  assert.match(noKey, /Not running: COACH_API_KEY must be set/);
  const tiny = parseArgs(['--judge', '--yes-spend', '--max-usd', '0.0001'], '');
  const capped = await captured(() => runJudge({ generated, rows: [], options: tiny, env: { ...KEY } }));
  process.exitCode = 0;
  assert.match(capped, /Not running: the worst case \$[\d.]+ is above --max-usd/);
});

test('two prompts are estimated for generation as well as judging', async () => {
  const options = parseArgs(['--judge', '--prompt-a', 'before', '--prompt-b', 'current'], '');
  const out = await captured(() => runJudge({ generated, rows: [], options, env: { ...KEY } }));
  process.exitCode = 0;
  assert.match(out, /with two prompts/);
  assert.match(out, /4 model calls/, 'a judge call and a generation call for each of the two prompts');
});

test('started from the command line: --judge alone, or with no key, estimates and exits 2 without calling anything', () => {
  const env: Record<string, string | undefined> = { ...process.env, CEBOLA_NO_DOTENV: '1' };
  delete env.COACH_API_KEY;
  delete env.NODE_TEST_CONTEXT;
  // GitHub Actions sets both CI and GITHUB_ACTIONS; the gate refuses on either, so a clean run needs both gone.
  delete env.CI;
  delete env.GITHUB_ACTIONS;
  const a = spawnSync(process.execPath, [RUN, '--judge', '--case', 'ledger-adapt-4d'], { env, encoding: 'utf8' });
  assert.equal(a.status, 2, a.stderr);
  assert.match(a.stdout, /Estimate for 1 profile/);
  assert.match(a.stdout, /Not running: this run spends money/);
  const b = spawnSync(process.execPath, [RUN, '--judge', '--yes-spend', '--case', 'ledger-adapt-4d'], { env, encoding: 'utf8' });
  assert.equal(b.status, 2);
  assert.match(b.stdout, /COACH_API_KEY must be set in the shell/);
  const ci = spawnSync(process.execPath, [RUN, '--judge', '--yes-spend', '--case', 'ledger-adapt-4d'], {
    env: { ...env, GITHUB_ACTIONS: 'true' },
    encoding: 'utf8',
  });
  assert.equal(ci.status, 2, ci.stderr);
  assert.match(ci.stdout, /never runs in CI/);
});

test('under CI or GitHub Actions the judge refuses before anything else, even with --yes-spend and a key', () => {
  for (const flag of ['CI', 'GITHUB_ACTIONS']) {
    const env: Record<string, string | undefined> = { ...process.env, CEBOLA_NO_DOTENV: '1', COACH_API_KEY: 'not-a-real-key', [flag]: 'true' };
    delete env.NODE_TEST_CONTEXT;
    const r = spawnSync(process.execPath, [RUN, '--judge', '--yes-spend', '--case', 'ledger-adapt-4d'], { env, encoding: 'utf8' });
    assert.equal(r.status, 2, `${flag}: ${r.stderr}`);
    assert.match(r.stdout, /never runs in CI/, flag);
  }
});

test('the offline run reads no key, does not load the SDK client and never asks for money', () => {
  const run = readFileSync(RUN, 'utf8');
  assert.ok(!/from '@anthropic-ai\/sdk'/.test(run), 'run.ts does not import the SDK');
  assert.match(run, /await import\('\.\/judge\.ts'\)/, 'the judge module is loaded only when --judge is given');
  assert.ok(!/loadLocalEnv|dotenv/.test(run + readFileSync(fileURLToPath(new URL('./judge.ts', import.meta.url)), 'utf8')), 'the repo .env is never read');
});

test('--prompt-a before is the old system prompt with the old user message; current is the new pair; a file replaces only the system prompt', () => {
  const before = resolvePrompt('before');
  const current = resolvePrompt('current');
  assert.match(before.system, /^You are Coach, the personal trainer behind a strength-training app/);
  assert.match(current.system, /^You are Coach, the personal trainer inside a strength-training app/);
  assert.equal(before.message, legacyUserMessage);
  assert.equal(current.message, buildUserMessage);
  const file = resolvePrompt(fileURLToPath(new URL('./rubric.md', import.meta.url)));
  assert.equal(file.message, buildUserMessage);
  assert.throws(() => resolvePrompt('/no/such/prompt.md'));
});

test('the old prompt file is the one committed at 87abf3a, so the comparison is against what was really sent', () => {
  const before = readFileSync(new URL('../fixtures/legacy/prompt-2.0.2/system.md', import.meta.url), 'utf8');
  assert.equal(before.length, 3697);
  assert.match(before, /slots marked `anchor: true`/);
});

test('the new user message, names included, is at least 15 percent smaller than the old one for a four-day gym profile, and the system prompt stays small', () => {
  const c = loadCases().find((x) => x.name === 'intermediate-hypertrophy-4d-gym-intensity');
  assert.ok(c);
  const g = generateCase(c);
  const args = { skeleton: g.skeleton, candidates: g.candidates, profile: c.profile, facts: { lines: ['Completed 11 of 12 planned sessions in the last 28 days.'] } };
  const old = legacyUserMessage(args).length;
  const now = buildUserMessage(args).length;
  assert.ok(now <= old * 0.85, `${now} against ${old} characters`);
  assert.ok(resolvePrompt('current').system.length < 5000, 'the stable system prompt stays small');
});

test('the price table has the default model, and an estimate for a model with no price fails loudly', () => {
  assert.ok(PRICES[DEFAULT_MODEL], `PRICES has no entry for the default model ${DEFAULT_MODEL}`);
  assert.throws(() => estimateCost([{ inputText: 'x', typicalOutput: 1, maxOutput: 1, model: 'claude-not-priced' }]), /no price known for claude-not-priced/);
  assert.throws(() =>
    estimateCost([
      { inputText: 'x', typicalOutput: 1, maxOutput: 1, model: DEFAULT_MODEL },
      { inputText: 'x', typicalOutput: 1, maxOutput: 1, model: 'claude-not-priced' },
    ]),
  );
});

test('a generation that may be sent back is estimated at every attempt: input sent and output cap written each time', () => {
  const one = estimateCost([{ inputText: 'x'.repeat(3000), typicalOutput: 500, maxOutput: 8192, model: DEFAULT_MODEL }]);
  const three = estimateCost([{ inputText: 'x'.repeat(3000), typicalOutput: 500, maxOutput: 8192, model: DEFAULT_MODEL, attempts: MAX_ATTEMPTS }]);
  assert.equal(three.inputTokens, one.inputTokens * MAX_ATTEMPTS);
  assert.equal(three.maxOutputTokens, one.maxOutputTokens * MAX_ATTEMPTS);
  assert.ok(Math.abs(three.worstCaseUsd - one.worstCaseUsd * MAX_ATTEMPTS) < 1e-12);
  assert.equal(three.typicalUsd, one.typicalUsd, 'the typical case is one attempt');
});

test('the attempts a generation may use shrink with the budget left: all, one, or stop', () => {
  const worst = (n: number) => n / 8;
  assert.equal(attemptsAllowed(1, worst), MAX_ATTEMPTS);
  assert.equal(attemptsAllowed(0.375, worst), MAX_ATTEMPTS, 'exactly the worst case fits');
  assert.equal(attemptsAllowed(0.25, worst), 1, 'below one worst-case call of three attempts');
  assert.equal(attemptsAllowed(0.125, worst), 1);
  assert.equal(attemptsAllowed(0.1, worst), null, 'not even one attempt fits: stop');
});

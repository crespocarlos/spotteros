import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { PROMPT_VERSION } from '../config.ts';
import { modelAnswer } from '../fixtures.ts';
import type { ModelClient, ModelRequest } from '../model/llm.ts';
import { dollars, PRICES } from '../model/prices.ts';
import { loadCases } from './cases.ts';
import type { Generated } from './generate.ts';
import { generateCase } from './generate.ts';
import { runRecord } from './record.ts';
import type { Recording } from './recordings.ts';
import { recordingDir, replayRecordings } from './recordings.ts';
import { evaluate, renderReport, summarizeRecorded } from './report.ts';
import { parseArgs } from './run.ts';
import { VALIDATORS } from './validators.ts';

const caseNamed = (name: string): Generated => {
  const c = loadCases().find((x) => x.name === name);
  assert.ok(c, name);
  return generateCase(c);
};
const ledger = caseNamed('ledger-adapt-4d');
const beginner = caseNamed('beginner-strength-3d-gym');
const answerFor = (g: Generated) => modelAnswer({ skeleton: g.skeleton, candidates: g.candidates, profile: g.case.profile });
const KEY = { COACH_API_KEY: 'sk-test-not-real' };
const tempRoot = () => mkdtempSync(join(tmpdir(), 'recorded-'));

/** A fake client: answers with `answer(request)` and the given usage, and keeps every request. */
function fakeClient(answer: (r: ModelRequest) => unknown, usage = { inputTokens: 1000, outputTokens: 500 }) {
  const requests: ModelRequest[] = [];
  const client: ModelClient = {
    async createMessage(request) {
      requests.push(request);
      return { toolInput: answer(request), usage, stopReason: 'tool_use' };
    },
  };
  return { client, requests };
}

async function quietly(fn: () => Promise<void>): Promise<void> {
  const log = console.log;
  console.log = () => {};
  try {
    await fn();
  } finally {
    console.log = log;
  }
}

const readRecording = (path: string): Recording => JSON.parse(readFileSync(path, 'utf8')) as Recording;

test('--record saves every call of the configured provider and model with its metadata and cost', async () => {
  const root = tempRoot();
  const answer = answerFor(ledger);
  const fake = fakeClient(() => answer);
  await quietly(() => runRecord({ generated: [ledger], options: parseArgs(['--record', '--yes-spend'], ''), env: KEY, root, makeClient: () => fake.client, today: () => '2026-12-11' }));
  assert.equal(process.exitCode ?? 0, 0);
  const file = join(recordingDir(root, 'anthropic', 'claude-sonnet-5-5'), 'ledger-adapt-4d.json');
  const r = readRecording(file);
  assert.deepEqual([r.provider, r.model, r.promptVersion, r.recordedAt, r.profile], ['anthropic', 'claude-sonnet-5-5', PROMPT_VERSION, '2026-12-11', 'ledger-adapt-4d']);
  assert.equal(r.attempts, fake.requests.length);
  assert.equal(r.calls.length, fake.requests.length);
  assert.deepEqual(
    r.stopReasons,
    fake.requests.map(() => 'tool_use'),
  );
  assert.deepEqual(r.calls[0], { toolInput: answer, usage: { inputTokens: 1000, outputTokens: 500 }, stopReason: 'tool_use' });
  assert.deepEqual(r.usage, { inputTokens: 1000 * r.attempts, outputTokens: 500 * r.attempts });
  assert.deepEqual(r.price, PRICES['claude-sonnet-5-5']);
  assert.equal(r.costUsd, dollars(r.usage.inputTokens, r.usage.outputTokens, PRICES['claude-sonnet-5-5'] as { input: number; output: number }));
});

test('--record names the folder after an OpenAI-compatible model whose name is not a path, and prices it from the owner variables', async () => {
  const root = tempRoot();
  const env = { ...KEY, COACH_PROVIDER: 'openai-compatible', COACH_BASE_URL: 'http://localhost:1/v1', COACH_MODEL: 'org/model:7b', COACH_PRICE_INPUT_PER_MTOK: '1', COACH_PRICE_OUTPUT_PER_MTOK: '2' };
  const fake = fakeClient(() => answerFor(ledger));
  await quietly(() => runRecord({ generated: [ledger], options: parseArgs(['--record', '--yes-spend'], ''), env, root, makeClient: () => fake.client }));
  const dir = recordingDir(root, 'openai-compatible', 'org/model:7b');
  assert.equal(dir.startsWith(join(root, 'openai-compatible')), true);
  const r = readRecording(join(dir, 'ledger-adapt-4d.json'));
  assert.equal(r.model, 'org/model:7b');
  assert.deepEqual(r.price, { input: 1, output: 2 });
});

test('--record stops before the next profile once the real spend passes --max-usd', async () => {
  const root = tempRoot();
  // A million output tokens a call: $10 at the default model's price, above the $5 cap after the first profile.
  const answer = answerFor(ledger);
  const fake = fakeClient(() => answer, { inputTokens: 0, outputTokens: 1_000_000 });
  await quietly(() => runRecord({ generated: [ledger, beginner], options: parseArgs(['--record', '--yes-spend', '--max-usd', '5'], ''), env: KEY, root, makeClient: () => fake.client }));
  process.exitCode = 0;
  const dir = recordingDir(root, 'anthropic', 'claude-sonnet-5-5');
  assert.deepEqual(readdirSync(dir), ['ledger-adapt-4d.json']);
  assert.equal(fake.requests.length, readRecording(join(dir, 'ledger-adapt-4d.json')).attempts, 'no call was made for the second profile');
});

test('--record without --yes-spend, without a key or under a worst case above the cap makes no client and writes nothing', async () => {
  const root = tempRoot();
  const never = () => {
    throw new Error('no client may be made');
  };
  for (const [argv, env] of [
    [['--record'], KEY],
    [['--record', '--yes-spend'], {}],
    [['--record', '--yes-spend'], { ...KEY, CI: 'true' }],
    [['--record', '--yes-spend', '--max-usd', '0.0001'], KEY],
  ] as const) {
    await quietly(() => runRecord({ generated: [ledger], options: parseArgs(argv, ''), env, root, makeClient: never }));
    assert.equal(process.exitCode, 2, argv.join(' '));
    process.exitCode = 0;
  }
  assert.deepEqual(readdirSync(root), []);
});

/** A recording as `--record` writes it, made here by hand in a temp folder: it never enters the repo. */
function writeFixture(root: string, r: Omit<Recording, 'stopReasons' | 'usage' | 'price' | 'costUsd'> & { costUsd: number }): void {
  const replies = r.calls.filter((c) => !('error' in c)) as { usage: { inputTokens: number; outputTokens: number }; stopReason: string | null }[];
  const usage = { inputTokens: replies.reduce((n, c) => n + c.usage.inputTokens, 0), outputTokens: replies.reduce((n, c) => n + c.usage.outputTokens, 0) };
  const dir = recordingDir(root, r.provider, r.model);
  mkdirSync(dir, { recursive: true });
  const full: Recording = { ...r, stopReasons: replies.map((c) => c.stopReason), usage, price: { input: 2, output: 10 } };
  writeFileSync(join(dir, `${r.profile}.json`), JSON.stringify(full));
}

test('the replay of recorded real runs gives the per-model fallback, retries, tokens, cost and validator numbers, and flags a stale prompt', async () => {
  const root = tempRoot();
  const base = { provider: 'anthropic', model: 'model-a', promptVersion: PROMPT_VERSION, recordedAt: '2026-12-11', maxAttempts: 3 };
  // Cut off once, then a good answer: accepted on the second attempt.
  writeFixture(root, {
    ...base,
    profile: 'ledger-adapt-4d',
    attempts: 2,
    costUsd: 0.01,
    calls: [
      { toolInput: null, stopReason: 'max_tokens', usage: { inputTokens: 100, outputTokens: 50 } },
      { toolInput: answerFor(ledger), stopReason: 'tool_use', usage: { inputTokens: 200, outputTokens: 60 } },
    ],
  });
  // Never calls the tool: the planner's fallback.
  writeFixture(root, {
    ...base,
    profile: 'beginner-strength-3d-gym',
    attempts: 3,
    costUsd: 0.03,
    calls: [1, 2, 3].map(() => ({ toolInput: null, stopReason: 'end_turn', usage: { inputTokens: 10, outputTokens: 5 } })),
  });
  writeFixture(root, { ...base, profile: 'a-profile-since-renamed', attempts: 1, costUsd: 0.5, calls: [] });
  writeFixture(root, {
    ...base,
    provider: 'openai-compatible',
    model: 'model-b',
    promptVersion: 'coach-0.0.1',
    profile: 'ledger-adapt-4d',
    attempts: 1,
    costUsd: 0.02,
    calls: [{ toolInput: answerFor(ledger), stopReason: 'tool_use', usage: { inputTokens: 300, outputTokens: 90 } }],
  });

  const models = await replayRecordings([ledger, beginner], root);
  const a = models.find((m) => m.model === 'model-a');
  const b = models.find((m) => m.model === 'model-b');
  assert.ok(a && b);
  assert.deepEqual(a.orphans, ['a-profile-since-renamed']);
  assert.deepEqual(
    a.entries.map((e) => [e.recording.profile, e.fallbackUsed]),
    [
      ['beginner-strength-3d-gym', true],
      ['ledger-adapt-4d', false],
    ],
  );

  const s = summarizeRecorded(a);
  assert.equal(s.plans, 2);
  assert.equal(s.fallbacks, 1);
  assert.equal(s.retries, 1 + 2);
  assert.equal(s.plansRetried, 2);
  assert.equal(s.inputTokensPerPlan, (300 + 30) / 2);
  assert.equal(s.outputTokensPerPlan, (110 + 15) / 2);
  assert.ok(Math.abs(s.usdTotal - 0.04) < 1e-12);
  assert.ok(Math.abs(s.usdPerPlan - 0.02) < 1e-12);
  assert.deepEqual(s.dates, ['2026-12-11']);
  assert.equal(s.stale, false);
  const expected: Record<string, number> = {};
  for (const v of VALIDATORS) {
    const n = a.entries.map((e) => evaluate(e.row.generated)).filter((row) => row.verdicts[v.id]?.applicable && !row.verdicts[v.id]?.pass).length;
    if (n > 0) expected[v.id] = n;
  }
  assert.deepEqual(s.validatorFailures, expected);

  const sb = summarizeRecorded(b);
  assert.equal(sb.stale, true);
  assert.deepEqual(sb.promptVersions, ['coach-0.0.1']);
  const report = renderReport({ rows: [], modelRows: [], modelNotes: [], recorded: models });
  const section = report.slice(report.indexOf('### openai-compatible / model-b'));
  assert.ok(section.includes('coach-0.0.1') && section.includes(PROMPT_VERSION), 'the stale section names both prompts');
});

test('with no real recording the report names the command that records one', async () => {
  const root = tempRoot();
  assert.deepEqual(await replayRecordings([ledger], root), []);
  assert.deepEqual(await replayRecordings([ledger], join(root, 'missing')), []);
  assert.equal(existsSync(join(root, 'missing')), false);
  const report = renderReport({ rows: [], modelRows: [], modelNotes: [], recorded: [] });
  assert.ok(report.includes('coach:eval -- --record --yes-spend'));
});

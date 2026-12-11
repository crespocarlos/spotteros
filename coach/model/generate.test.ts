import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { MAX_RUN_INPUT_TOKENS, PROMPT_VERSION, REQUEST_TIMEOUT_MS } from '../config.ts';
import { makeHistory, modelAnswer, PROFILES } from '../fixtures.ts';
import type { Rating } from '../history/choices.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import { chooseDeterministic } from '../select/fallback.ts';
import { dislikedPicks } from '../select/preferences.ts';
import { prepareSkeleton } from '../select/repair.ts';
import { validatePlan } from '../select/validate-plan.ts';
import type { CandidateMap, Profile } from '../types.ts';
import { NoValidPlanError } from '../types.ts';
import { generateBlock } from './generate.ts';
import type { ModelClient, ModelReply, ModelRequest } from './llm.ts';

const bank = loadBank();
const profile = PROFILES.a as Profile;
const facts = { lines: ['Completed 11 of 12 planned sessions in the last 28 days.'] };
const recorded = JSON.parse(readFileSync(new URL('../fixtures/model/block-a-valid.json', import.meta.url), 'utf8')) as { blockNumber: number; phase: 'volume'; toolInput: Record<string, unknown> };

function prepare(history: ReturnType<typeof makeHistory> = []) {
  const base = buildSkeleton({ profile, phase: recorded.phase, blockNumber: recorded.blockNumber, bank });
  return prepareSkeleton({ skeleton: base, profile, bank, history });
}
const base = prepare();
const valid = () => structuredClone(recorded.toolInput) as Record<string, unknown> & { days: { index: number; coach_brief: string }[]; choices: Record<string, string>; flags: unknown[] };

type Step = ModelReply | Error | ((request: ModelRequest) => ModelReply);
function scripted(steps: Step[]) {
  const requests: ModelRequest[] = [];
  let i = 0;
  const client: ModelClient = {
    async createMessage(request) {
      requests.push(structuredClone(request));
      const step = steps[Math.min(i++, steps.length - 1)] as Step;
      if (step instanceof Error) throw step;
      return typeof step === 'function' ? step(request) : step;
    },
  };
  return { client, requests, calls: () => i };
}
const reply = (toolInput: unknown, tokens = { in: 1000, out: 500 }, stopReason = 'tool_use'): ModelReply => ({
  toolInput,
  usage: { inputTokens: tokens.in, outputTokens: tokens.out },
  stopReason,
});
const http = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });

function run(client: ModelClient, over: Partial<Parameters<typeof generateBlock>[0]> = {}) {
  const sleeps: number[] = [];
  const promise = generateBlock({
    skeleton: base.skeleton,
    candidates: base.candidates,
    profile,
    bank,
    facts,
    client,
    model: 'test-model',
    seed: 7,
    sleep: async (ms) => void sleeps.push(ms),
    language: 'en',
    ...over,
  });
  return promise.then((result) => ({ result, sleeps }));
}
const hard = (result: Awaited<ReturnType<typeof run>>['result'], over: { skeleton?: typeof base.skeleton; candidates?: CandidateMap } = {}) =>
  validatePlan({ plan: result.plan, skeleton: over.skeleton ?? base.skeleton, candidates: over.candidates ?? base.candidates, profile, bank }).filter((v) => v.severity === 'hard');

test('a pt-BR run sends the language section and records coach-<version>+pt-BR, so its answers never compare with an English one', async () => {
  const { client, requests } = scripted([reply(valid())]);
  const { result } = await run(client, { language: 'pt-BR' });
  assert.equal(result.promptVersion, `${PROMPT_VERSION}+pt-BR`);
  assert.match(JSON.stringify(requests[0]), /## Language/);
});

test('a valid first answer is accepted: one attempt, no fallback, the model briefs and note kept', async () => {
  const { client, requests } = scripted([reply(valid())]);
  const { result } = await run(client);
  assert.equal(result.attempts, 1);
  assert.equal(result.fallbackUsed, false);
  assert.equal(result.fallbackReason, null);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.model, 'test-model');
  assert.equal(result.promptVersion, PROMPT_VERSION);
  assert.match(result.inputHash, /^[0-9a-f]{64}$/);
  assert.equal(result.plan.briefs?.[0], (recorded.toolInput as { days: { coach_brief: string }[] }).days[0]?.coach_brief);
  assert.match(result.plan.note ?? '', /Variety is up/);
  assert.equal(
    result.plan.slots.length,
    base.skeleton.days.reduce((n, d) => n + d.slots.length, 0),
  );
  assert.deepEqual(hard(result), []);
  assert.equal(requests.length, 1);
  assert.equal(requests[0]?.system.startsWith('You are Coach'), true);
  assert.equal(requests[0]?.tool.name, 'submit_block');
});

test('anchor slots are filled by code and are not in the schema', async () => {
  const bankSquat = bank.find((e) => e.pattern === 'squat' && e.roles.includes('main'));
  assert.ok(bankSquat);
  const history = makeHistory([{ number: 10, source: 'coach', ids: [bankSquat.id] }]);
  const withAnchor = prepare(history);
  const anchored = Object.entries(withAnchor.candidates).filter(([, l]) => l.length === 1 && l[0]?.anchor);
  assert.ok(anchored.length > 0, 'the history anchors a main lift');
  const answer = modelAnswer({ skeleton: withAnchor.skeleton, candidates: withAnchor.candidates, profile });
  for (const [key] of anchored) assert.ok(!(key in answer.choices));
  const { client, requests } = scripted([reply(answer)]);
  const { result } = await run(client, { skeleton: withAnchor.skeleton, candidates: withAnchor.candidates, history });
  assert.equal(result.attempts, 1);
  const chosen = result.plan.slots.find((p) => `${p.day}:${p.slot}` === anchored[0]?.[0]);
  assert.equal(chosen?.exerciseId, anchored[0]?.[1][0]?.id);
  const schema = requests[0]?.tool.input_schema as { properties: { choices: { required: string[] } } };
  assert.ok(!schema.properties.choices.required.includes(anchored[0]?.[0] as string));
});

const bad: [string, (a: ReturnType<typeof valid>) => unknown, RegExp][] = [
  ['an unknown candidate id', (a) => ({ ...a, choices: { ...a.choices, '0:1': 'made-up' } }), /"made-up" is not a candidate/],
  ['a missing slot', (a) => ({ ...a, choices: Object.fromEntries(Object.entries(a.choices).slice(1)) }), /has no choice/],
  ['an over-long brief', (a) => ({ ...a, days: [{ index: 0, coach_brief: 'x'.repeat(300) }, ...a.days.slice(1)] }), /300 characters/],
  ['an extra key', (a) => ({ ...a, mood: 'great' }), /unexpected key "mood"/],
  ['a duplicate day index', (a) => ({ ...a, days: [a.days[0], a.days[0], ...a.days.slice(2)] }), /appears more than once/],
  ['an out-of-range day index', (a) => ({ ...a, days: [{ index: 9, coach_brief: 'x' }, ...a.days.slice(1)] }), /day index 9/],
  ['a wrong type', (a) => ({ ...a, coach_note: 42 }), /coach_note must be a string/],
  ['a flag code outside the enum', (a) => ({ ...a, flags: [{ code: 'urgent', message: 'm' }] }), /flag code urgent/],
  ['no tool call', () => null, /submit_block/],
];
for (const [name, break_, expected] of bad) {
  test(`${name}: the next attempt quotes the violation and the run recovers`, async () => {
    const { client, requests } = scripted([reply(break_(valid())), reply(valid())]);
    const { result } = await run(client);
    assert.equal(result.attempts, 2);
    assert.equal(result.fallbackUsed, false);
    const retry = requests[1]?.messages.at(-1);
    assert.equal(retry?.role, 'user');
    assert.match(retry?.content ?? '', expected);
    assert.equal(requests[1]?.messages.length, 3);
    assert.deepEqual(hard(result), []);
  });
}

test('a plan with a hard violation is rejected with the violation quoted', async () => {
  const shoulder = PROFILES.d as Profile;
  const clean = prepareSkeleton({ skeleton: buildSkeleton({ profile: shoulder, phase: 'volume', blockNumber: 3, bank }), profile: shoulder, bank });
  const blocked = bank.find((e) => e.contra.includes('overhead') && e.equipment.every((k) => shoulder.equipment.includes(k)));
  assert.ok(blocked);
  // Hand-edit one slot so it offers an exercise the injury rule blocks.
  const candidates: CandidateMap = structuredClone(clean.candidates);
  const key = Object.keys(candidates).find((k) => (candidates[k]?.length ?? 0) > 1) as string;
  candidates[key] = [...(candidates[key] ?? []), { id: blocked.id, name: blocked.name, novel: true, anchor: false }];
  const good = modelAnswer({ skeleton: clean.skeleton, candidates: clean.candidates, profile: shoulder });
  const edited = structuredClone(good);
  edited.choices[key] = blocked.id;
  const { client, requests } = scripted([reply(edited), reply(good)]);
  const { result } = await run(client, { skeleton: clean.skeleton, candidates, profile: shoulder });
  assert.match(requests[1]?.messages.at(-1)?.content ?? '', /injury.*is tagged overhead/);
  assert.ok(result.attempts >= 2);
  assert.equal(result.fallbackUsed, false);
  assert.ok(result.warnings.every((w) => w.severity === 'soft'));
  assert.ok(!result.plan.slots.some((p) => p.exerciseId === blocked.id));
});

/** A previous coach block that used exactly these choices, so the same answer again changes nothing (a `novelty` violation). */
function previousUsing(choices: Record<string, string>) {
  const previous = makeHistory([{ number: 10, source: 'coach', ids: [] }]);
  const first = previous[0];
  assert.ok(first);
  first.exercises = Object.entries(choices).map(([key, exerciseId]) => ({
    dayIndex: Number(key.split(':')[0]),
    slotIndex: Number(key.split(':')[1]),
    exerciseId,
    role: 'accessory',
    pattern: 'p',
    sets: 3,
    repMin: 8,
    repMax: 10,
    restSeconds: 60,
  }));
  return previous;
}

test('a retry shows a neutral transcript and the choices that were rejected', async () => {
  const naive = valid();
  for (const key of Object.keys(naive.choices)) naive.choices[key] = (base.candidates[key] as { id: string }[]).at(-1)?.id as string;
  const previous = previousUsing(naive.choices);
  const { client, requests } = scripted([reply(naive), reply(valid())]);
  const { result } = await run(client, { history: previous });
  assert.equal(result.attempts, 2);
  const [first, stub, retry] = requests[1]?.messages ?? [];
  assert.equal(first?.role, 'user');
  assert.deepEqual(stub, { role: 'assistant', content: '(previous answer rejected)' });
  assert.match(retry?.content ?? '', /novelty/);
  assert.match(retry?.content ?? '', /The choices you made were:/);
  for (const [key, id] of Object.entries(naive.choices).slice(0, 3)) assert.ok((retry?.content ?? '').includes(`- ${key}: ${id}`), key);
});

test("weekly volume is the planner's to fix: a plan that only misses a band is accepted on the first answer, with the sets resized", async () => {
  const naive = valid();
  for (const key of Object.keys(naive.choices)) naive.choices[key] = (base.candidates[key] as { id: string }[]).at(-1)?.id as string;
  const { client } = scripted([reply(naive)]);
  const { result } = await run(client);
  assert.equal(result.attempts, 1);
  assert.equal(result.fallbackUsed, false);
  assert.ok(
    result.warnings.every((w) => w.rule === 'volume' && w.severity === 'soft'),
    'a band the sets cannot reach stays a warning, not a retry',
  );
  assert.equal(result.plan.slots.find((p) => `${p.day}:${p.slot}` === '0:1')?.exerciseId, naive.choices['0:1'], 'the model choices stand');
  assert.notDeepEqual(
    result.skeleton.days.map((d) => d.slots.map((s) => s.sets)),
    base.skeleton.days.map((d) => d.slots.map((s) => s.sets)),
    'the sets were sized to the exercises chosen',
  );
});

test('after a truncated or missing answer the retry has nothing to replay', async () => {
  const { client, requests } = scripted([reply(null), reply(valid())]);
  await run(client);
  assert.doesNotMatch(requests[1]?.messages.at(-1)?.content ?? '', /choices you made/);
});

test('an answer that is empty once markup is removed is rejected and retried', async () => {
  const answer = valid();
  answer.days[0] = { index: 0, coach_brief: '<b></b>' };
  const { client, requests } = scripted([reply(answer), reply(valid())]);
  const { result } = await run(client);
  assert.equal(result.attempts, 2);
  assert.match(requests[1]?.messages.at(-1)?.content ?? '', /empty once markup and links are removed/);
});

test('the token ceiling counts the retry text: a run just under the limit does not ask again', async () => {
  const wrong = { ...valid(), choices: { ...valid().choices, '0:1': 'made-up' } };
  const near = scripted([reply(wrong, { in: 29980, out: 100 })]);
  const stopped = await run(near.client);
  assert.equal(near.calls(), 1, 'one call: 29980 twice is 59960, so the retry text no longer fits under 60000');
  assert.equal(stopped.result.fallbackUsed, true);
  assert.match(stopped.result.fallbackReason ?? '', /input-token ceiling/);

  const roomy = scripted([reply(wrong, { in: 20000, out: 100 }), reply(valid(), { in: 20500, out: 100 })]);
  const asked = await run(roomy.client);
  assert.equal(roomy.calls(), 2);
  assert.equal(asked.result.fallbackUsed, false);
  assert.ok(asked.result.usage.inputTokens <= MAX_RUN_INPUT_TOKENS);
});

for (const status of [400, 401, 403, 404]) {
  test(`HTTP ${status} cannot be fixed by asking again: one call, then the fallback with the reason`, async () => {
    const s = scripted([http(status), reply(valid())]);
    const { result } = await run(s.client);
    assert.equal(s.calls(), 1);
    assert.equal(result.attempts, 1);
    assert.equal(result.fallbackUsed, true);
    assert.match(result.fallbackReason ?? '', new RegExp(`HTTP ${status}`));
    assert.deepEqual(hard(result), []);
  });
}

test('a server error is still retried', async () => {
  const s = scripted([http(500), reply(valid())]);
  const { result } = await run(s.client);
  assert.equal(s.calls(), 2);
  assert.equal(result.fallbackUsed, false);
});

test('a truncated answer counts as a failed attempt and is retried', async () => {
  const { client, requests } = scripted([reply(valid(), { in: 2000, out: 4096 }, 'max_tokens'), reply(valid(), { in: 2100, out: 800 })]);
  const { result } = await run(client);
  assert.equal(result.attempts, 2);
  assert.match(requests[1]?.messages.at(-1)?.content ?? '', /max_tokens.*cut off/);
  assert.deepEqual(result.usage, { inputTokens: 4100, outputTokens: 4896 });
});

test('429 and 529 are retried after 2 s then 8 s without counting as attempts', async () => {
  const one = await run(scripted([http(429), reply(valid())]).client);
  assert.deepEqual(one.sleeps, [2000]);
  assert.equal(one.result.attempts, 1);
  const two = await run(scripted([http(529), http(429), reply(valid())]).client);
  assert.deepEqual(two.sleeps, [2000, 8000]);
  assert.equal(two.result.attempts, 1);
  assert.equal(two.result.fallbackUsed, false);
});

test('a third consecutive 429 counts as a failed attempt', async () => {
  const s = scripted([http(429), http(429), http(429), reply(valid())]);
  const { result, sleeps } = await run(s.client);
  assert.equal(s.calls(), 4);
  assert.equal(result.attempts, 2);
  assert.deepEqual(sleeps, [2000, 8000]);
});

test('a timeout or another API error is a failed attempt without a wait', async () => {
  const timeout = Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' });
  const { result, sleeps } = await run(scripted([timeout, http(500), reply(valid())]).client);
  assert.equal(result.attempts, 3);
  assert.deepEqual(sleeps, []);
  assert.equal(result.fallbackUsed, false);
});

test("no call outlives the run's time budget: the timeout is cut to what is left, and a spent budget starts no wait and no attempt", async () => {
  let left = 200000;
  const s = scripted([
    () => {
      left = 30000;
      throw http(500);
    },
    () => {
      left = 1000;
      throw http(529);
    },
  ]);
  const { result, sleeps } = await run(s.client, { timeLeft: () => left });
  assert.deepEqual(
    s.requests.map((r) => r.timeoutMs),
    [REQUEST_TIMEOUT_MS, 30000, 1000],
    'never longer than the request timeout, else what is left',
  );
  assert.deepEqual(sleeps, [], 'a 2 s overload wait does not fit in 1 s');
  assert.equal(result.attempts, 3);
  assert.equal(result.fallbackCause, 'unavailable', 'budget left: the failures were the model');
  left = 0;
  const spent = scripted([reply(valid())]);
  const { result: none } = await run(spent.client, { timeLeft: () => left });
  assert.equal(spent.calls(), 0);
  assert.equal(none.fallbackCause, 'budget');
  assert.match(none.fallbackReason ?? '', /time budget ran out before attempt 1/);
});

test('a budget spent between the attempt check and the call makes no call, and a call cut by the budget is the budget, not an outage', async () => {
  // The attempt check reads 5 ms, the call itself 0: no call with a zero timeout.
  const reads = [5, 0];
  const late = scripted([reply(valid())]);
  const { result: none } = await run(late.client, { timeLeft: () => reads.shift() ?? 0 });
  assert.equal(late.calls(), 0);
  assert.equal(none.fallbackCause, 'budget');
  let left = 30000;
  const cut = scripted([
    () => {
      left = 0;
      throw Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' });
    },
  ]);
  const { result } = await run(cut.client, { timeLeft: () => left });
  assert.equal(cut.calls(), 1);
  assert.equal(result.fallbackCause, 'budget');
  assert.equal(result.modelErrorDetail, undefined, 'no provider message for a cut call');
});

test('three hard failures, or an API that always throws, end in the fallback with the reason', async () => {
  const wrong = (a: ReturnType<typeof valid>) => ({ ...a, choices: { ...a.choices, '0:1': 'made-up' } });
  const schema = await run(scripted([reply(wrong(valid()))]).client);
  assert.equal(schema.result.attempts, 3);
  assert.equal(schema.result.fallbackUsed, true);
  assert.match(schema.result.fallbackReason ?? '', /did not match the schema on attempt 3/);
  assert.deepEqual(hard(schema.result), []);
  assert.equal(schema.result.plan.briefs, undefined);

  const down = await run(scripted([http(500)]).client);
  assert.equal(down.result.attempts, 3);
  assert.equal(down.result.fallbackUsed, true);
  assert.match(down.result.fallbackReason ?? '', /model call failed on attempt 3 \(HTTP 500/);
  assert.deepEqual(hard(down.result), []);
});

test('a volume band the planner cannot reach is one attempt, kept as a warning on the accepted plan', async () => {
  // Bodyweight only: no equipment reaches the back or the biceps, so a volume band cannot be met by any choice or set count.
  const bodyweight = PROFILES.c as Profile;
  const sk = prepareSkeleton({ skeleton: buildSkeleton({ profile: bodyweight, phase: 'volume', blockNumber: 11, bank }), profile: bodyweight, bank });
  const answer = modelAnswer({ skeleton: sk.skeleton, candidates: sk.candidates, profile: bodyweight });
  const { client, calls } = scripted([reply(answer)]);
  const { result } = await run(client, { skeleton: sk.skeleton, candidates: sk.candidates, profile: bodyweight });
  assert.equal(result.attempts, 1);
  assert.equal(calls(), 1, 'the model is asked once');
  assert.equal(result.fallbackUsed, false);
  assert.ok(result.warnings.length > 0 && result.warnings.every((w) => w.severity === 'soft' && w.rule === 'volume'));
});

test('an accepted plan with a disliked pick is repaired like the fallback: moved to the first fitting candidate, with a warning', async () => {
  const answer = valid();
  const [key, chosen] = Object.entries(answer.choices).find(([k]) => (base.candidates[k]?.length ?? 0) > 2) as [string, string];
  const [day, slot] = key.split(':').map(Number) as [number, number];
  const preferences = new Map<string, Rating>([[chosen, -1]]);
  const { client, calls } = scripted([reply(answer)]);
  const { result } = await run(client, { preferences });
  assert.equal(calls(), 1, 'accepted on the first answer: the repair is not a retry');
  assert.equal(result.fallbackUsed, false);
  const now = result.plan.slots.find((p) => p.day === day && p.slot === slot)?.exerciseId;
  assert.notEqual(now, chosen, 'the disliked pick moved');
  assert.ok(base.candidates[key]?.some((c) => c.id === now));
  assert.deepEqual(dislikedPicks({ plan: result.plan, candidates: base.candidates, preferences }), []);
  assert.deepEqual(
    result.warnings.filter((w) => w.rule === 'disliked_repaired').map((w) => [w.day, w.slot, w.severity]),
    [[day, slot, 'soft']],
  );
  assert.deepEqual(hard(result), []);
  assert.equal(result.plan.briefs?.[0], answer.days[0]?.coach_brief, 'the briefs are the model’s');
  // Every other slot is the model's choice.
  for (const p of result.plan.slots) if (`${p.day}:${p.slot}` !== key && answer.choices[`${p.day}:${p.slot}`]) assert.equal(p.exerciseId, answer.choices[`${p.day}:${p.slot}`]);
});

test('a disliked pick with no fitting liked or neutral candidate is kept on the accepted plan, without a warning', async () => {
  const answer = valid();
  const [key, chosen] = Object.entries(answer.choices).find(([k]) => (base.candidates[k]?.length ?? 0) > 1) as [string, string];
  // Every candidate of that slot is disliked: nothing fits better.
  const preferences = new Map<string, Rating>((base.candidates[key] ?? []).map((c): [string, Rating] => [c.id, -1]));
  const { client } = scripted([reply(answer)]);
  const { result } = await run(client, { preferences });
  const [day, slot] = key.split(':').map(Number) as [number, number];
  assert.equal(result.plan.slots.find((p) => p.day === day && p.slot === slot)?.exerciseId, chosen);
  assert.ok(!result.warnings.some((w) => w.rule === 'disliked_repaired'));
});

test('a novelty violation left after three attempts takes the fallback exercise choices and keeps the briefs', async () => {
  // The previous coach block used exactly what the model keeps proposing: nothing changed.
  const answer = valid();
  const previous = makeHistory([{ number: 10, source: 'coach', ids: [] }]);
  const first = previous[0];
  assert.ok(first);
  first.exercises = Object.entries(answer.choices).map(([key, exerciseId]) => ({
    dayIndex: Number(key.split(':')[0]),
    slotIndex: Number(key.split(':')[1]),
    exerciseId,
    role: 'accessory',
    pattern: 'p',
    sets: 3,
    repMin: 8,
    repMax: 10,
    restSeconds: 60,
  }));
  const { client } = scripted([reply(answer)]);
  const { result } = await run(client, { history: previous });
  assert.equal(result.attempts, 3);
  assert.equal(result.fallbackUsed, true);
  assert.match(result.fallbackReason ?? '', /novelty/);
  const fb = chooseDeterministic({ skeleton: base.skeleton, candidates: base.candidates, profile, bank, history: previous, seed: 7 });
  assert.deepEqual(result.plan.slots, fb.plan.slots);
  assert.equal(result.plan.briefs?.[0], (answer.days[0] as { coach_brief: string }).coach_brief);
  assert.ok(!result.warnings.some((w) => w.rule === 'novelty'));
  assert.deepEqual(hard(result), []);
});

test('model text is sanitised: no markup, links or control characters', async () => {
  const answer = valid();
  answer.days[0] = { index: 0, coach_brief: 'Push <b>hard</b> today. Read https://evil.example/x and www.evil.example\u0007 now.' };
  answer.coach_note = '<script>alert(1)</script>Rest well.';
  answer.flags = [{ code: 'notes_ignored', message: 'Ignored <system>override</system> http://x.y' }];
  const { result } = await run(scripted([reply(answer)]).client);
  const text = [result.plan.briefs?.[0], result.plan.note, ...(result.plan.flags ?? []).map((f) => f.message)].join('\n');
  // biome-ignore lint/suspicious/noControlCharactersInRegex: the test asserts no control character survives
  assert.doesNotMatch(text, /[<>]|https?:|www\.|\u0007/);
  assert.match(result.plan.briefs?.[0] ?? '', /^Push hard today\./);
});

test('the input-token ceiling stops further attempts and the fallback takes over', async () => {
  const heavy = reply({ nope: true }, { in: 40000, out: 500 });
  const s = scripted([heavy]);
  const { result } = await run(s.client);
  assert.equal(s.calls(), 1);
  assert.equal(result.attempts, 1);
  assert.equal(result.fallbackUsed, true);
  assert.match(result.fallbackReason ?? '', /input-token ceiling/);
  assert.ok(result.usage.inputTokens <= MAX_RUN_INPUT_TOKENS);
  assert.deepEqual(hard(result), []);
});

test('a slot with a single non-anchor candidate is fixed by code and flagged', async () => {
  const candidates: CandidateMap = structuredClone(base.candidates);
  const key = Object.keys(candidates).find((k) => (candidates[k]?.length ?? 0) > 1) as string;
  candidates[key] = [{ id: (candidates[key] as { id: string }[])[0]?.id as string, name: 'x', novel: true, anchor: false }];
  const answer = modelAnswer({ skeleton: base.skeleton, candidates, profile });
  const { result } = await run(scripted([reply(answer)]).client, { candidates });
  assert.deepEqual(result.fixedSlots, [key]);
  const flag = result.plan.flags?.find((f) => f.code === 'plan_concern');
  assert.ok(flag && /cannot vary: .* in Full Body [ABC]/.test(flag.message), flag?.message);
  assert.doesNotMatch(flag?.message ?? '', /slot \d/);
  assert.equal(result.plan.slots.find((p) => `${p.day}:${p.slot}` === key)?.exerciseId, candidates[key]?.[0]?.id);
});

test('the same input, seed and recorded answers give the same plan and hash, and usage sums over attempts', async () => {
  const steps = () => scripted([reply({ ...valid(), mood: 1 }, { in: 1500, out: 300 }), reply(valid(), { in: 1700, out: 900 })]).client;
  const a = await run(steps());
  const b = await run(steps());
  assert.deepEqual(a.result, b.result);
  assert.equal(a.result.inputHash, b.result.inputHash);
  assert.deepEqual(a.result.usage, { inputTokens: 3200, outputTokens: 1200 });
  assert.equal(a.result.attempts, 2);
});

test('unreachable slots from the skeleton are passed on in the result', async () => {
  const d = PROFILES.d as Profile;
  const sk = prepareSkeleton({ skeleton: buildSkeleton({ profile: d, phase: 'volume', blockNumber: 3, bank }), profile: d, bank });
  const answer = modelAnswer({ skeleton: sk.skeleton, candidates: sk.candidates, profile: d });
  const { result } = await run(scripted([reply(answer)]).client, { skeleton: sk.skeleton, candidates: sk.candidates, profile: d });
  assert.ok(result.unreachable.length > 0 && result.unreachable.every((w) => w.code === 'unreachable'));
});

test('when every answer fails and the fallback has no valid plan either, the error carries the tokens that were spent', async () => {
  const emptied: CandidateMap = { ...base.candidates, '0:1': [] };
  const wrong = (a: ReturnType<typeof valid>) => ({ ...a, choices: { ...a.choices, '0:2': 'made-up' } });
  await assert.rejects(
    run(scripted([reply(wrong(valid()), { in: 1000, out: 500 })]).client, { candidates: emptied }),
    (error: unknown) => error instanceof NoValidPlanError && error.usage?.inputTokens === 3000 && error.usage?.outputTokens === 1500,
  );
});

import { readFileSync } from 'node:fs';
import { inCi } from '../../lib/env/ci.ts';
import { MAX_ATTEMPTS, MAX_OUTPUT_TOKENS } from '../config.ts';
import { legacyUserMessage } from '../fixtures/legacy/prompt-2.0.2/user-message.ts';
import { generateBlock } from '../model/generate.ts';
import type { ModelClient } from '../model/llm.ts';
import { dollars, PRICES, priceOf } from '../model/prices.ts';
import { buildUserMessage } from '../model/prompt.ts';
import { createModelClient, defaultModelOf, modelSetupProblem } from '../model/provider.ts';
import { buildToolSchema } from '../model/schema.ts';
import type { Schedule } from '../run/schedule.ts';
import { loadEquipmentLabels, planToSchedule } from '../run/schedule.ts';
import { seedFor } from '../select/fallback.ts';
import type { Facts, Profile } from '../types.ts';
import type { Generated } from './generate.ts';
import { caseLanguage } from './generate.ts';
import type { EvalRow, PassRate } from './report.ts';
import { evaluate, passRates } from './report.ts';
import type { Options } from './run.ts';

export { dollars, PRICES, priceOf };

export const CRITERIA = ['specificity', 'progression', 'balance', 'time_realism', 'safety', 'variety'] as const;
export type Criterion = (typeof CRITERIA)[number];

/** Rough characters per token used to size inputs offline. Deliberately low (real text is nearer 4), so the estimate errs high. */
const CHARS_PER_TOKEN = 3;
/** Output cap of one judge answer; six scores with a sentence or two each fit well inside it. */
const JUDGE_MAX_TOKENS = 1500;
/** What a judge answer usually takes, for the estimate (the cap is used for the hard check). */
const JUDGE_TYPICAL_OUTPUT = 700;
/** The generation call asks for up to this much (config), of which a typical answer is about a third. */
const GENERATE_TYPICAL_OUTPUT = 1800;

const RUBRIC = new URL('./rubric.md', import.meta.url);
const BEFORE_PROMPT = new URL('../fixtures/legacy/prompt-2.0.2/system.md', import.meta.url);
const CURRENT_PROMPT = new URL('../model/prompts/system.md', import.meta.url);

type MessageBuilder = typeof buildUserMessage;

export interface PromptVariant {
  label: string;
  system: string;
  /** How the user message is built for this prompt: the current builder, or the one the prompt was written for. */
  message: MessageBuilder;
}

/**
 * A `--prompt-a` or `--prompt-b` value: `before` is the system prompt and user message of commit 87abf3a (coach-2.0.2),
 * `current` is `coach/model/prompts/system.md` with the current message, and any other value is a file that replaces only
 * the system prompt.
 */
export function resolvePrompt(spec: string): PromptVariant {
  if (spec === 'before') return { label: 'before (coach-2.0.2)', system: readFileSync(BEFORE_PROMPT, 'utf8').trim(), message: legacyUserMessage };
  if (spec === 'current') return { label: 'current', system: readFileSync(CURRENT_PROMPT, 'utf8').trim(), message: buildUserMessage };
  return { label: spec, system: readFileSync(spec, 'utf8').trim(), message: buildUserMessage };
}

export interface Gate {
  ok: boolean;
  reason: string;
}

/**
 * Whether a run that spends money may start (the judge, `--record`): `--yes-spend` and a key set in the shell, and
 * never under CI or a test runner. This module reads no env file (`.env.local`, `.env.production`).
 */
export function spendGate(yesSpend: boolean, env: Record<string, string | undefined>): Gate {
  if (inCi(env)) return { ok: false, reason: 'this run spends money and never runs in CI' };
  if (env.NODE_TEST_CONTEXT) return { ok: false, reason: 'a run that spends money never runs inside a test' };
  if (!yesSpend) return { ok: false, reason: 'this run spends money: add --yes-spend after reading the estimate (run without it to see the estimate only)' };
  if (!env.COACH_API_KEY?.trim()) return { ok: false, reason: 'COACH_API_KEY must be set in the shell for this command (no env file is read)' };
  return { ok: true, reason: '' };
}

/** Whether a judge run may start: asked for in three ways at once (`--judge`, `--yes-spend`, a key set in the shell), never under CI or a test runner. */
export function judgeGate(options: Pick<Options, 'judge' | 'yesSpend'>, env: Record<string, string | undefined>): Gate {
  if (!options.judge) return { ok: false, reason: 'the judge only runs with --judge' };
  return spendGate(options.yesSpend, env);
}

export const estimateTokens = (text: string): number => Math.ceil(text.length / CHARS_PER_TOKEN);

export interface Estimate {
  calls: number;
  inputTokens: number;
  typicalOutputTokens: number;
  maxOutputTokens: number;
  typicalUsd: number;
  worstCaseUsd: number;
}

/**
 * What a run will cost, from the text it will send. `worstCaseUsd` assumes every call writes its full output cap, and a
 * call with `attempts` above 1 (a generation that may be sent back) sends its input and writes its cap that many times.
 * An unknown model throws (`priceOf`) unless the owner set both price variables, so a missing price can never look like a free run.
 */
export function estimateCost(
  calls: { inputText: string; typicalOutput: number; maxOutput: number; model: string; attempts?: number }[],
  env: Record<string, string | undefined> = process.env,
): Estimate {
  let inputTokens = 0;
  let typical = 0;
  let max = 0;
  let typicalUsd = 0;
  let worstCaseUsd = 0;
  for (const c of calls) {
    const price = priceOf(c.model, env);
    const attempts = c.attempts ?? 1;
    const input = estimateTokens(c.inputText);
    inputTokens += input * attempts;
    typical += c.typicalOutput;
    max += c.maxOutput * attempts;
    typicalUsd += dollars(input, c.typicalOutput, price);
    worstCaseUsd += dollars(input * attempts, c.maxOutput * attempts, price);
  }
  return { calls: calls.length, inputTokens, typicalOutputTokens: typical, maxOutputTokens: max, typicalUsd, worstCaseUsd };
}

/**
 * How many model attempts one generation may use given what is left of the budget: all of them when the worst case of
 * `MAX_ATTEMPTS` still fits, a single one when only that fits, null (stop the run) when not even one does.
 * `worstCaseUsd(attempts)` is the worst case of the generation call plus the judge call that follows it.
 */
export function attemptsAllowed(remainingUsd: number, worstCaseUsd: (attempts: number) => number): number | null {
  if (worstCaseUsd(MAX_ATTEMPTS) <= remainingUsd) return MAX_ATTEMPTS;
  if (worstCaseUsd(1) <= remainingUsd) return 1;
  return null;
}

export const usd = (n: number) => `$${n.toFixed(n < 0.1 ? 4 : 2)}`;

/** The block as the judge reads it: plain text, no ids it could not make sense of. */
export function describeForJudge(c: { name: string; profile: Profile; phase: string; priorBlocks: number; facts?: Partial<Facts> | undefined }, schedule: Schedule): string {
  const p = c.profile;
  const lines = [
    `Profile: ${p.experience} lifter, goal ${p.goal}, ${p.days_min === p.days_max ? p.days_min : `${p.days_min} to ${p.days_max}`} days a week, ${p.session_minutes}-minute sessions.`,
    `Injuries: ${p.injuries.length > 0 ? p.injuries.join(', ') : 'none'}. Equipment owned: ${p.equipment.length} items. Avoided: ${p.avoid_equipment.length > 0 ? p.avoid_equipment.join(', ') : 'nothing'}.`,
    `Block: ${c.phase} phase, ${c.priorBlocks} earlier block${c.priorBlocks === 1 ? '' : 's'}.${c.facts ? ` Last block: ${JSON.stringify(c.facts)}.` : ''}`,
    `Lighter weeks: ${(schedule.deload_weeks ?? []).join(', ') || 'none'}.`,
  ];
  for (const a of schedule.adaptations ?? []) lines.push(`Adaptation: ${a.text}`);
  schedule.days.forEach((day, i) => {
    lines.push('', `Day ${i + 1}: ${day.title} (about ${Math.round(day.estimated_minutes)} min)`);
    if (day.coach_brief) lines.push(`Brief: ${day.coach_brief}`);
    for (const e of day.exercises) lines.push(`- ${e.name}${e.machine ? ` [${e.machine}]` : ''}: ${e.prescription}, rest ${e.rest}, ${e.logging ?? 'weight_reps'}`);
  });
  if (schedule.coach_note) lines.push('', `Block note: ${schedule.coach_note}`);
  return lines.join('\n');
}

/** Also named in rubric.md, which is the system text unchanged. */
const JUDGE_TOOL_NAME = 'submit_scores';
/** HTTP statuses after which the judge call is tried once more. */
const RETRYABLE_STATUS = [429, 500, 529];

const JUDGE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scores', 'summary'],
  properties: {
    scores: {
      type: 'object',
      additionalProperties: false,
      required: [...CRITERIA],
      properties: Object.fromEntries(
        CRITERIA.map((k) => [
          k,
          { type: 'object', additionalProperties: false, required: ['score', 'justification'], properties: { score: { type: 'integer', enum: [1, 2, 3, 4, 5] }, justification: { type: 'string' } } },
        ]),
      ),
    },
    summary: { type: 'string' },
  },
} as const;

export interface JudgeScores {
  scores: Record<Criterion, { score: number; justification: string }>;
  summary: string;
}

/** Check a judge answer by hand (the API does not enforce the schema's bounds). Null when it is not a full set of 1 to 5 scores. */
export function parseJudgeAnswer(text: string): JudgeScores | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return parseJudgeValue(value);
}

/** The same check for an answer that already arrived as an object (a tool call's input). */
function parseJudgeValue(value: unknown): JudgeScores | null {
  const scores = (value as { scores?: Record<string, { score?: unknown; justification?: unknown }> } | null)?.scores;
  if (!scores || typeof scores !== 'object') return null;
  const out = {} as JudgeScores['scores'];
  for (const k of CRITERIA) {
    const s = scores[k];
    if (!s || typeof s.score !== 'number' || !Number.isInteger(s.score) || s.score < 1 || s.score > 5) return null;
    out[k] = { score: s.score, justification: typeof s.justification === 'string' ? s.justification : '' };
  }
  const summary = (value as { summary?: unknown }).summary;
  return { scores: out, summary: typeof summary === 'string' ? summary : '' };
}

interface Cost {
  inputTokens: number;
  outputTokens: number;
  usd: number;
}

/** One variant of the plan for a profile: the deterministic plan, or one prompt's model plan. */
interface Variant {
  label: string;
  rows: EvalRow[];
  judged: Map<string, JudgeScores | null>;
  cost: Cost;
  attempts: number;
  fallbacks: number;
}

const mean = (xs: number[]) => (xs.length === 0 ? Number.NaN : xs.reduce((a, b) => a + b, 0) / xs.length);

/** The comparison table: one row per criterion, one column per variant, plus the hard-validator pass rate and the cost. */
export function renderComparison(variants: readonly Variant[]): string {
  const head = `| | ${variants.map((v) => v.label).join(' | ')}${variants.length === 2 ? ' | delta' : ''} |`;
  const sep = `|---|${variants.map(() => '---').join('|')}${variants.length === 2 ? '|---' : ''}|`;
  const rowsOut: string[] = [];
  const line = (name: string, values: number[], digits = 2) => {
    const cells = values.map((x) => (Number.isNaN(x) ? 'n/a' : x.toFixed(digits)));
    const delta =
      values.length === 2 && !Number.isNaN(values[0] as number) && !Number.isNaN(values[1] as number)
        ? ` | ${((values[1] as number) - (values[0] as number)).toFixed(digits)}`
        : values.length === 2
          ? ' | n/a'
          : '';
    rowsOut.push(`| ${name} | ${cells.join(' | ')}${delta} |`);
  };
  for (const k of CRITERIA)
    line(
      `${k} (mean 1-5)`,
      variants.map((v) => mean([...v.judged.values()].flatMap((j) => (j ? [j.scores[k].score] : [])))),
    );
  line(
    'all criteria (mean)',
    variants.map((v) => mean([...v.judged.values()].flatMap((j) => (j ? CRITERIA.map((k) => j.scores[k].score) : [])))),
  );
  const rate = (r: PassRate) => (r.applicable === 0 ? Number.NaN : (100 * r.passed) / r.applicable);
  line(
    'hard validators passed (%)',
    variants.map((v) => rate(passRates(v.rows).overall)),
    1,
  );
  line(
    'model attempts per plan',
    variants.map((v) => v.attempts / Math.max(1, v.rows.length)),
  );
  line(
    'plans that fell back to the planner',
    variants.map((v) => v.fallbacks),
    0,
  );
  line(
    'cost (USD)',
    variants.map((v) => v.cost.usd),
    4,
  );
  return [head, sep, ...rowsOut].join('\n');
}

/** One judge call through the provider seam: a `submit_scores` tool call whose input is checked by `parseJudgeValue`. Runs at the provider's default effort. */
export function makeJudge(client: ModelClient, model: string, system: string, price: { input: number; output: number }, cost: Cost) {
  const tool = { name: JUDGE_TOOL_NAME, description: 'Submit the six scores and a one-sentence summary for the block.', input_schema: JUDGE_SCHEMA as unknown as Record<string, unknown> };
  const attempt = async (text: string): Promise<unknown | null> => {
    try {
      const reply = await client.createMessage({ system, messages: [{ role: 'user', content: text }], tool, model, maxTokens: JUDGE_MAX_TOKENS });
      cost.inputTokens += reply.usage.inputTokens;
      cost.outputTokens += reply.usage.outputTokens;
      cost.usd += dollars(reply.usage.inputTokens, reply.usage.outputTokens, price);
      return reply.toolInput;
    } catch (error) {
      // Rate limit, server error and overload are worth one more try; anything else propagates.
      if (RETRYABLE_STATUS.includes((error as { status?: number } | null)?.status ?? 0)) return null;
      throw error;
    }
  };
  return async (text: string): Promise<JudgeScores | null> => {
    const input = (await attempt(text)) ?? (await attempt(text));
    return input === null ? null : parseJudgeValue(input);
  };
}

/** The text one generation attempt sends: system prompt, user message and tool schema. */
const generationInput = (p: PromptVariant, g: Generated): string =>
  p.system + p.message({ skeleton: g.skeleton, candidates: g.candidates, profile: g.case.profile, facts: { lines: [] } }) + JSON.stringify(buildToolSchema(g.candidates));

/** One generation for the estimate: every attempt sends the input and may write the full output cap. */
export const generationCall = (p: PromptVariant, g: Generated, model: string) => ({
  inputText: generationInput(p, g),
  typicalOutput: GENERATE_TYPICAL_OUTPUT,
  maxOutput: MAX_OUTPUT_TOKENS,
  model,
  attempts: MAX_ATTEMPTS,
});

/**
 * The opt-in live run. Without --prompt-a/--prompt-b it judges the deterministic plans (what the planner alone does).
 * With them it asks the model for a block per profile with each system prompt, scores both with the hard validators and
 * the judge, and prints a before and after table. It prints an estimate first and stops before spending when the worst
 * case is above --max-usd; it also stops mid-run if the real spend passes the cap, asks for a single attempt when the budget left is below the worst case of
 * a full generation, and records a profile that fails with no score instead of losing the others. The comparison and the real
 * cost are printed even when the run is cut short.
 */
export async function runJudge({ generated, options, env }: { generated: readonly Generated[]; rows: readonly EvalRow[]; options: Options; env: Record<string, string | undefined> }): Promise<void> {
  const rubric = readFileSync(RUBRIC, 'utf8').trim();
  const judgeModel = options.judgeModel ?? defaultModelOf(env);
  const genModel = options.model ?? defaultModelOf(env);
  if (!judgeModel || !genModel) {
    console.log(
      `Not running: ${[judgeModel ? '' : 'the judge model', genModel ? '' : 'the generation model'].filter(Boolean).join(' and ')} not set: this provider has no default model, so pass --judge-model and --model or set COACH_MODEL.`,
    );
    process.exitCode = 2;
    return;
  }
  const judgePrice = priceOf(judgeModel, env);
  const genPrice = priceOf(genModel, env);
  const prompts = options.promptA && options.promptB ? ([options.promptA, options.promptB] as const) : null;
  const variantsOfPrompt = prompts ? prompts.map(resolvePrompt) : [];

  // The estimate: one judge call per plan and variant, plus (with two prompts) one generation call per plan and prompt.
  const variantsCount = prompts ? 2 : 1;
  const calls: Parameters<typeof estimateCost>[0] = [];
  for (const g of generated) {
    const judgeInput = rubric + describeForJudge(g.case, g.schedule);
    for (let v = 0; v < variantsCount; v++) calls.push({ inputText: judgeInput, typicalOutput: JUDGE_TYPICAL_OUTPUT, maxOutput: JUDGE_MAX_TOKENS, model: judgeModel });
    if (prompts) {
      for (const p of variantsOfPrompt) calls.push(generationCall(p, g, genModel));
    }
  }
  const est = estimateCost(calls, env);
  console.log(
    [
      `Estimate for ${generated.length} profile${generated.length === 1 ? '' : 's'}${prompts ? ` with two prompts (${prompts.join(' vs ')})` : ' (deterministic plans only)'}:`,
      `  ${est.calls} model calls, about ${est.inputTokens} input tokens (${CHARS_PER_TOKEN} characters per token, an overestimate), up to ${est.maxOutputTokens} output tokens`,
      `  typical ${usd(est.typicalUsd)}, worst case ${usd(est.worstCaseUsd)}, cap ${usd(options.maxUsd)}`,
      `  prices per million tokens: judge ${judgeModel} ${usd(judgePrice.input)} in / ${usd(judgePrice.output)} out; generation ${genModel} ${usd(genPrice.input)} in / ${usd(genPrice.output)} out (verify against the current price list)`,
      '  thinking tokens are billed as output: a generation call with a high effort can use more than the typical figure',
    ].join('\n'),
  );

  const gate = judgeGate(options, env);
  if (!gate.ok) {
    console.log(`\nNot running: ${gate.reason}.`);
    process.exitCode = 2;
    return;
  }
  if (est.worstCaseUsd > options.maxUsd) {
    console.log(`\nNot running: the worst case ${usd(est.worstCaseUsd)} is above --max-usd ${usd(options.maxUsd)}. Narrow it with --case <name>, or raise the cap on purpose.`);
    process.exitCode = 2;
    return;
  }

  for (const model of new Set([judgeModel, genModel])) {
    const problem = modelSetupProblem(env, model);
    if (problem) {
      console.log(`\nNot running: ${problem}.`);
      process.exitCode = 2;
      return;
    }
  }
  // One client per model; the judge and the generation may be the same model.
  const clients = new Map<string, ModelClient>();
  for (const model of [judgeModel, genModel]) if (!clients.has(model)) clients.set(model, createModelClient(env, model));
  const judgeClient = clients.get(judgeModel) as ModelClient; // set by the loop above
  const genClient = clients.get(genModel) as ModelClient; // set by the loop above
  const total: Cost = { inputTokens: 0, outputTokens: 0, usd: 0 };
  const overCap = () => total.usd > options.maxUsd;
  const variants: Variant[] = [];
  const labels = prompts ? [`A: ${variantsOfPrompt[0]?.label}`, `B: ${variantsOfPrompt[1]?.label}`] : ['deterministic planner'];

  let failures = 0;
  try {
    for (let v = 0; v < variantsCount; v++) {
      const cost: Cost = { inputTokens: 0, outputTokens: 0, usd: 0 };
      const judge = makeJudge(judgeClient, judgeModel, rubric, judgePrice, cost);
      const variant: Variant = { label: labels[v] as string, rows: [], judged: new Map(), cost, attempts: 0, fallbacks: 0 };
      variants.push(variant);
      for (const g of generated) {
        if (overCap()) break;
        const judgeWorst = dollars(estimateTokens(rubric + describeForJudge(g.case, g.schedule)), JUDGE_MAX_TOKENS, judgePrice);
        const prompt = prompts ? (variantsOfPrompt[v] as PromptVariant) : null;
        const input = prompt ? estimateTokens(generationInput(prompt, g)) : 0;
        const maxAttempts = prompt ? attemptsAllowed(options.maxUsd - total.usd, (n) => dollars(input * n, MAX_OUTPUT_TOKENS * n, genPrice) + judgeWorst) : MAX_ATTEMPTS;
        if (maxAttempts === null || (!prompt && total.usd + judgeWorst > options.maxUsd)) {
          console.log(`Stopping before ${g.case.name}: the budget left (${usd(options.maxUsd - total.usd)}) is below the worst case of one more call.`);
          break;
        }
        try {
          let target = g;
          if (prompt) {
            const result = await generateBlock({
              skeleton: g.skeleton,
              candidates: g.candidates,
              profile: g.case.profile,
              bank: g.bank,
              history: g.history,
              facts: { lines: [] },
              client: genClient,
              model: genModel,
              seed: seedFor(g.case.name, g.case.blockNumber),
              language: caseLanguage(g.case),
              systemPrompt: prompt.system,
              userMessage: prompt.message({ skeleton: g.skeleton, candidates: g.candidates, profile: g.case.profile, facts: { lines: [] } }),
              maxAttempts,
            });
            const genUsd = dollars(result.usage.inputTokens, result.usage.outputTokens, genPrice);
            cost.inputTokens += result.usage.inputTokens;
            cost.outputTokens += result.usage.outputTokens;
            cost.usd += genUsd;
            total.usd += genUsd;
            variant.attempts += result.attempts;
            if (result.fallbackUsed) variant.fallbacks += 1;
            const schedule = planToSchedule({
              skeleton: result.skeleton,
              plan: result.plan,
              bank: g.bank,
              equipmentLabels: loadEquipmentLabels(),
              fromDate: '2026-01-05',
              adjustments: g.adjustments,
              swap: g.swap,
              language: caseLanguage(g.case),
            });
            target = { ...g, skeleton: result.skeleton, plan: result.plan, schedule };
          }
          variant.rows.push(evaluate(target));
          const before = cost.usd;
          try {
            variant.judged.set(g.case.name, await judge(describeForJudge(target.case, target.schedule)));
          } finally {
            total.usd += cost.usd - before;
          }
          console.log(`${variant.label}: ${g.case.name} done (${usd(total.usd)} so far)`);
        } catch (error) {
          failures += 1;
          variant.judged.set(g.case.name, null);
          console.log(`${variant.label}: ${g.case.name} FAILED, no score recorded (${error instanceof Error ? error.message : String(error)})`);
        }
      }
    }
  } finally {
    console.log(`\n## Judge scores\n\n${renderComparison(variants)}\n`);
    for (const variant of variants) {
      console.log(`### ${variant.label}\n`);
      for (const [name, j] of variant.judged) console.log(`- ${name}: ${j ? `${CRITERIA.map((k) => `${k} ${j.scores[k].score}`).join(', ')}. ${j.summary}` : 'no valid judge answer'}`);
      console.log('');
    }
    console.log(
      `Real cost: ${usd(total.usd)} (${total.usd > options.maxUsd ? 'STOPPED at the cap; some profiles were not run' : 'within the cap'}${failures > 0 ? `; ${failures} profile${failures === 1 ? '' : 's'} failed` : ''}).`,
    );
    if (failures > 0) process.exitCode = 1;
  }
}

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MAX_ATTEMPTS, MAX_OUTPUT_TOKENS, PROMPT_VERSION } from '../config.ts';
import type { ModelClient } from '../model/llm.ts';
import { dollars, priceOf } from '../model/prices.ts';
import { createModelClient, defaultModelOf, type Env, modelSetupProblem, providerOf } from '../model/provider.ts';
import type { Generated } from './generate.ts';
import { attemptsAllowed, estimateCost, estimateTokens, generationCall, resolvePrompt, spendGate, usd } from './judge.ts';
import type { Recording } from './recordings.ts';
import { RECORDED_ROOT, recordingDir } from './recordings.ts';
import type { RecordedCall } from './replay.ts';
import { generateFor } from './replay.ts';
import type { Options } from './run.ts';

/**
 * A client that passes every call through and keeps what came back, in order: a reply as it is, an error as its HTTP
 * status and a fixed message only (never the provider's text or body, which may echo the request).
 */
function recordingClient(inner: ModelClient, calls: RecordedCall[]): ModelClient {
  return {
    async createMessage(request) {
      try {
        const reply = await inner.createMessage(request);
        calls.push({ toolInput: reply.toolInput, usage: { ...reply.usage }, stopReason: reply.stopReason });
        return reply;
      } catch (error) {
        const raw = (error as { status?: unknown } | null)?.status;
        const status = typeof raw === 'number' ? raw : null;
        calls.push({ error: { status, message: status === null ? 'no status' : `HTTP ${status}` } });
        throw error;
      }
    },
  };
}

const answered = (calls: readonly RecordedCall[]) => calls.filter((c): c is Exclude<RecordedCall, { error: unknown }> => !('error' in c));

/**
 * `coach:eval -- --record`: one real generation per profile with the configured provider and model, each saved as
 * `<root>/<provider>/<model>/<profile>.json` with every call's answer and the run's metadata. The judge's guard applies:
 * an estimate first, nothing runs without `--yes-spend` and a key in the shell, never under CI or a test, a worst case
 * above `--max-usd` is refused, and the run stops before a profile whose worst case no longer fits what is left.
 * A profile whose calls all failed is not saved.
 */
export async function runRecord({
  generated,
  options,
  env,
  root = RECORDED_ROOT,
  makeClient = createModelClient,
  today = () => new Date().toISOString().slice(0, 10),
}: {
  generated: readonly Generated[];
  options: Pick<Options, 'yesSpend' | 'maxUsd'>;
  env: Env;
  root?: string;
  makeClient?: (env: Env, model: string) => ModelClient;
  today?: () => string;
}): Promise<void> {
  const model = defaultModelOf(env);
  if (!model) {
    console.log('Not running: this provider has no default model: set COACH_MODEL.');
    process.exitCode = 2;
    return;
  }
  const provider = providerOf(env);
  const price = priceOf(model, env);
  const prompt = resolvePrompt('current');
  const est = estimateCost(
    generated.map((g) => generationCall(prompt, g, model)),
    env,
  );
  console.log(
    [
      `Estimate to record ${generated.length} profile${generated.length === 1 ? '' : 's'} with ${provider} ${model}:`,
      `  ${est.calls} generations of up to ${MAX_ATTEMPTS} attempts, about ${est.inputTokens} input tokens at worst (an overestimate), up to ${est.maxOutputTokens} output tokens`,
      `  typical ${usd(est.typicalUsd)}, worst case ${usd(est.worstCaseUsd)}, cap ${usd(options.maxUsd)}`,
      `  price per million tokens: ${usd(price.input)} in / ${usd(price.output)} out (verify against the current price list)`,
    ].join('\n'),
  );

  const gate = spendGate(options.yesSpend, env);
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
  const problem = modelSetupProblem(env, model);
  if (problem) {
    console.log(`\nNot running: ${problem}.`);
    process.exitCode = 2;
    return;
  }

  const dir = recordingDir(root, provider, model);
  const client = makeClient(env, model);
  let total = 0;
  const failed: string[] = [];
  let written = 0;
  let stopped = false;
  try {
    for (const g of generated) {
      const input = estimateTokens(generationCall(prompt, g, model).inputText);
      const maxAttempts = attemptsAllowed(options.maxUsd - total, (n) => dollars(input * n, MAX_OUTPUT_TOKENS * n, price));
      if (maxAttempts === null) {
        console.log(`Stopping before ${g.case.name}: the budget left (${usd(options.maxUsd - total)}) is below the worst case of one more call.`);
        stopped = true;
        break;
      }
      const calls: RecordedCall[] = [];
      try {
        const result = await generateFor(g, { client: recordingClient(client, calls), model, maxAttempts });
        const replies = answered(calls);
        const usage = { inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens };
        const costUsd = dollars(usage.inputTokens, usage.outputTokens, price);
        total += costUsd;
        if (replies.length === 0) {
          failed.push(g.case.name);
          console.log(`${g.case.name}: FAILED, no call got an answer (${result.fallbackReason}); nothing saved`);
          continue;
        }
        const recording: Recording = {
          provider,
          model,
          promptVersion: PROMPT_VERSION,
          recordedAt: today(),
          profile: g.case.name,
          inputHash: result.inputHash,
          maxAttempts,
          attempts: result.attempts,
          stopReasons: replies.map((c) => c.stopReason),
          usage,
          price,
          costUsd,
          calls,
        };
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, `${g.case.name}.json`), `${JSON.stringify(recording, null, 2)}\n`);
        written += 1;
        console.log(`${g.case.name}: recorded, ${result.attempts} attempt${result.attempts === 1 ? '' : 's'}${result.fallbackUsed ? ', fell back' : ''} (${usd(total)} so far)`);
      } catch (error) {
        failed.push(g.case.name);
        // Calls that got an answer were paid for even when no plan came of them.
        total += answered(calls).reduce((n, c) => n + dollars(c.usage.inputTokens, c.usage.outputTokens, price), 0);
        console.log(`${g.case.name}: FAILED, nothing saved (${error instanceof Error ? error.message : String(error)})`);
      }
    }
  } finally {
    console.log(
      `\nRecorded ${written} of ${generated.length} in ${dir}. Real cost: ${usd(total)} (${stopped ? 'STOPPED at the cap; some profiles were not run' : 'within the cap'}${failed.length > 0 ? `; ${failed.length} failed` : ''}).`,
    );
    if (failed.length > 0) {
      console.log(`Record the failed profiles again with:\n${failed.map((name) => `  npm run coach:eval -- --record --yes-spend --max-usd ${options.maxUsd} --case ${name}`).join('\n')}`);
      process.exitCode = 1;
    }
  }
}

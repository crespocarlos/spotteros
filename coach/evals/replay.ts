import type { GenerateResult } from '../model/generate.ts';
import { generateBlock } from '../model/generate.ts';
import type { ModelClient, ModelReply } from '../model/llm.ts';
import { seedFor } from '../select/fallback.ts';
import type { Generated } from './generate.ts';
import { scheduleFor } from './generate.ts';

/** One model call as a recording keeps it: the reply as the client returned it, or the error it threw. */
export type RecordedCall = ModelReply | { error: { status: number | null; message: string } };

/**
 * `generateBlock` for an eval profile, with the arguments a recording and its replay share, so a replay asks the
 * same questions in the same order as the run that was recorded.
 */
export function generateFor(g: Generated, run: { client: ModelClient; model: string; maxAttempts?: number; sleep?: (ms: number) => Promise<void> }): Promise<GenerateResult> {
  return generateBlock({
    skeleton: g.skeleton,
    candidates: g.candidates,
    profile: g.case.profile,
    bank: g.bank,
    history: g.history,
    facts: { lines: [] },
    client: run.client,
    model: run.model,
    seed: seedFor(g.case.name, g.case.blockNumber),
    preferences: g.preferences,
    ...(run.maxAttempts === undefined ? {} : { maxAttempts: run.maxAttempts }),
    ...(run.sleep === undefined ? {} : { sleep: run.sleep }),
  });
}

/** A model client that answers every call with one recorded answer and never touches the network. */
function recordedClient(answer: unknown): ModelClient {
  return {
    async createMessage() {
      return { toolInput: answer, usage: { inputTokens: 0, outputTokens: 0 }, stopReason: 'tool_use' };
    },
  };
}

/** A model client that plays recorded calls back in order: a reply is returned, an error thrown again with its status. A call past the end throws. */
function replayClient(calls: readonly RecordedCall[]): ModelClient {
  let next = 0;
  return {
    async createMessage() {
      const call = calls[next++];
      if (!call) throw new Error('the recording has no answer for this call');
      if ('error' in call) throw Object.assign(new Error(call.error.message), call.error.status === null ? {} : { status: call.error.status });
      return call;
    },
  };
}

export interface Replayed {
  generated: Generated;
  fallbackUsed: boolean;
  fallbackReason: string | null;
}

async function replay(g: Generated, client: ModelClient, maxAttempts?: number): Promise<Replayed> {
  const result = await generateFor(g, { client, model: 'recorded', sleep: async () => {}, ...(maxAttempts === undefined ? {} : { maxAttempts }) });
  // The reasons, the ratings line included, follow the plan that was accepted, as in a run.
  const { adjustments, schedule } = scheduleFor(g, result.skeleton, result.plan);
  return { generated: { ...g, adjustments, skeleton: result.skeleton, plan: result.plan, schedule }, fallbackUsed: result.fallbackUsed, fallbackReason: result.fallbackReason };
}

/**
 * Run a recorded `submit_block` answer through `generateBlock` (schema check, validator, retry and
 * fallback), then build the schedule the app would read. `fallbackUsed` says the answer was not accepted.
 */
export function replayRecorded(g: Generated, answer: unknown): Promise<Replayed> {
  return replay(g, recordedClient(answer));
}

/** Replay the calls of a real recording, in order, with the attempt limit the recorded run had. */
export function replayCalls(g: Generated, calls: readonly RecordedCall[], maxAttempts: number): Promise<Replayed> {
  return replay(g, replayClient(calls), maxAttempts);
}

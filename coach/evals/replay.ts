import type { GenerateResult } from '../model/generate.ts';
import { generateBlock } from '../model/generate.ts';
import type { ModelClient, ModelReply } from '../model/llm.ts';
import { seedFor } from '../select/fallback.ts';
import type { Generated } from './generate.ts';
import { caseLanguage, scheduleFor } from './generate.ts';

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
    language: caseLanguage(g.case),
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

/**
 * A model client that plays recorded calls back in order: a reply is returned, an error thrown again with its status.
 * A call past the end throws and sets `diverged`: the current code asked something the recorded run did not.
 */
function replayClient(calls: readonly RecordedCall[]): { client: ModelClient; diverged: () => boolean } {
  let next = 0;
  let diverged = false;
  const client: ModelClient = {
    async createMessage() {
      const call = calls[next++];
      if (!call) {
        diverged = true;
        throw new Error('the recording has no answer for this call');
      }
      if ('error' in call) throw Object.assign(new Error(call.error.message), call.error.status === null ? {} : { status: call.error.status });
      return call;
    },
  };
  return { client, diverged: () => diverged };
}

export interface Replayed {
  generated: Generated;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  /** sha256 of the user message this replay built (`GenerateResult.inputHash`). */
  inputHash: string;
}

async function replay(g: Generated, client: ModelClient, maxAttempts?: number): Promise<Replayed> {
  const result = await generateFor(g, { client, model: 'recorded', sleep: async () => {}, ...(maxAttempts === undefined ? {} : { maxAttempts }) });
  // The reasons, the ratings line included, follow the plan that was accepted, as in a run.
  const { adjustments, schedule } = scheduleFor(g, result.skeleton, result.plan);
  return {
    generated: { ...g, adjustments, skeleton: result.skeleton, plan: result.plan, schedule },
    fallbackUsed: result.fallbackUsed,
    fallbackReason: result.fallbackReason,
    inputHash: result.inputHash,
  };
}

/**
 * Run a recorded `submit_block` answer through `generateBlock` (schema check, validator, retry and
 * fallback), then build the schedule the app would read. `fallbackUsed` says the answer was not accepted.
 */
export function replayRecorded(g: Generated, answer: unknown): Promise<Replayed> {
  return replay(g, recordedClient(answer));
}

/** Replay the calls of a real recording, in order, with the attempt limit the recorded run had. `diverged`: the replay asked for more calls than were recorded. */
export async function replayCalls(g: Generated, calls: readonly RecordedCall[], maxAttempts: number): Promise<Replayed & { diverged: boolean }> {
  const played = replayClient(calls);
  const replayed = await replay(g, played.client, maxAttempts);
  return { ...replayed, diverged: played.diverged() };
}

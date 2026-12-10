import { generateBlock } from '../model/generate.ts';
import type { ModelClient } from '../model/llm.ts';
import { seedFor } from '../select/fallback.ts';
import type { Generated } from './generate.ts';
import { scheduleFor } from './generate.ts';

/** A model client that answers every call with one recorded answer and never touches the network. */
function recordedClient(answer: unknown): ModelClient {
  return {
    async createMessage() {
      return { toolInput: answer, usage: { inputTokens: 0, outputTokens: 0 }, stopReason: 'tool_use' };
    },
  };
}

/**
 * Run a recorded `submit_block` answer through `generateBlock` (schema check, validator, retry and
 * fallback), then build the schedule the app would read. `fallbackUsed` says the answer was not accepted.
 */
export async function replayRecorded(g: Generated, answer: unknown): Promise<{ generated: Generated; fallbackUsed: boolean; fallbackReason: string | null }> {
  const result = await generateBlock({
    skeleton: g.skeleton,
    candidates: g.candidates,
    profile: g.case.profile,
    bank: g.bank,
    history: g.history,
    facts: { lines: [] },
    client: recordedClient(answer),
    model: 'recorded',
    seed: seedFor(g.case.name, g.case.blockNumber),
    sleep: async () => {},
    preferences: g.preferences,
  });
  // The reasons, the ratings line included, follow the plan that was accepted, as in a run.
  const { adjustments, schedule } = scheduleFor(g, result.skeleton, result.plan);
  return { generated: { ...g, adjustments, skeleton: result.skeleton, plan: result.plan, schedule }, fallbackUsed: result.fallbackUsed, fallbackReason: result.fallbackReason };
}

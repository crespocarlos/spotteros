import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promptVersionFor } from '../config.ts';
import { loadCases } from './cases.ts';
import type { Generated } from './generate.ts';
import { caseLanguage } from './generate.ts';
import type { RecordedCall } from './replay.ts';
import { replayCalls } from './replay.ts';
import type { EvalRow } from './report.ts';
import { evaluate } from './report.ts';

/** `recorded/<provider>/<model>/<profile>.json` hold real runs; `recorded/simulated/` holds the simulated answers. */
export const RECORDED_ROOT = fileURLToPath(new URL('./recorded/', import.meta.url));
const SIMULATED = 'simulated';

/** One profile's real run: every model call as it came back, and what the run knew about it. Written only by `coach:eval -- --record`. */
export interface Recording {
  provider: string;
  model: string;
  promptVersion: string;
  /** `YYYY-MM-DD`, UTC. */
  recordedAt: string;
  profile: string;
  /** sha256 of the user message sent (`GenerateResult.inputHash`): a replay that builds another message is stale. */
  inputHash: string;
  /** The attempt limit the run had (lower than `MAX_ATTEMPTS` when the budget left allowed only one). */
  maxAttempts: number;
  /** Attempts `generateBlock` counted. */
  attempts: number;
  stopReasons: (string | null)[];
  usage: { inputTokens: number; outputTokens: number };
  /** Dollars per million tokens used for `costUsd`. */
  price: { input: number; output: number };
  costUsd: number;
  calls: RecordedCall[];
}

/**
 * The folder of one provider and model. A model name may hold characters a path may not (`org/model`): every byte
 * other than a letter, digit, `.` or `-` becomes `_` and two hex digits (`_` itself included), so two names never share
 * a folder. An empty name, or one of dots only, is refused.
 */
export function recordingDir(root: string, provider: string, model: string): string {
  const name = model.replace(/[^A-Za-z0-9.-]/gu, (c) => [...Buffer.from(c, 'utf8')].map((b) => `_${b.toString(16).toUpperCase().padStart(2, '0')}`).join(''));
  if (/^\.*$/.test(name)) throw new Error(`no folder can be named after the model "${model}"`);
  return join(root, provider, name);
}

interface RecordedEntry {
  recording: Recording;
  row: EvalRow;
  fallbackUsed: boolean;
  fallbackReason: string | null;
  /** The replay no longer asks what was recorded: another prompt version or user message, or more calls than were recorded. */
  stale: boolean;
}

export interface RecordedModel {
  provider: string;
  model: string;
  entries: RecordedEntry[];
  /** Recorded profiles with no eval profile of that name any more. */
  orphans: string[];
}

const dirs = (path: string): string[] =>
  readdirSync(path)
    .filter((f) => statSync(join(path, f)).isDirectory())
    .sort();

function readRecording(file: string): Recording {
  let r: Partial<Recording>;
  try {
    r = JSON.parse(readFileSync(file, 'utf8')) as Partial<Recording>;
  } catch (error) {
    throw new Error(`${file}: not a recording (${error instanceof Error ? error.message : String(error)})`);
  }
  for (const key of ['provider', 'model', 'promptVersion', 'recordedAt', 'profile', 'inputHash'] as const) if (typeof r[key] !== 'string') throw new Error(`${file}: not a recording (no ${key})`);
  if (!Array.isArray(r.calls) || typeof r.maxAttempts !== 'number' || typeof r.attempts !== 'number' || typeof r.costUsd !== 'number' || !r.usage)
    throw new Error(`${file}: not a recording (calls, maxAttempts, attempts, costUsd or usage missing)`);
  return r as Recording;
}

/**
 * Every real recording under `root`, replayed through the generate loop with a fake client that returns the recorded
 * calls in order, and scored with the hard validators. Profiles not in `generated` are skipped; a recorded profile
 * that no eval profile has any more is listed in `orphans`.
 */
export async function replayRecordings(generated: readonly Generated[], root: string = RECORDED_ROOT): Promise<RecordedModel[]> {
  if (!existsSync(root)) return [];
  const known = new Set(loadCases().map((c) => c.name));
  const byName = new Map(generated.map((g) => [g.case.name, g]));
  const out: RecordedModel[] = [];
  for (const provider of dirs(root).filter((d) => d !== SIMULATED)) {
    for (const modelDir of dirs(join(root, provider))) {
      const path = join(root, provider, modelDir);
      const files = readdirSync(path)
        .filter((f) => f.endsWith('.json'))
        .sort();
      if (files.length === 0) continue;
      const entries: RecordedEntry[] = [];
      const orphans: string[] = [];
      let first: Recording | null = null;
      for (const f of files) {
        const recording = readRecording(join(path, f));
        first ??= recording;
        const g = byName.get(recording.profile);
        if (!g) {
          if (!known.has(recording.profile)) orphans.push(recording.profile);
          continue;
        }
        const replayed = await replayCalls(g, recording.calls, recording.maxAttempts);
        const stale = replayed.diverged || replayed.inputHash !== recording.inputHash || recording.promptVersion !== promptVersionFor(caseLanguage(g.case));
        entries.push({ recording, row: evaluate(replayed.generated), fallbackUsed: replayed.fallbackUsed, fallbackReason: replayed.fallbackReason, stale });
      }
      if (first && (entries.length > 0 || orphans.length > 0)) out.push({ provider: first.provider, model: first.model, entries, orphans });
    }
  }
  return out;
}

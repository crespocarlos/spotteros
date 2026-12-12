import { normalizeName } from '../../scripts/exercises/validate.ts';
import type { BankEntry } from '../types.ts';

// What a schedule saved before the coach wrote ids and numbers holds: prescription and rest as text, exercises by
// name. The test seeds (`coach/test-seed.ts`) read them through these.

export interface Prescription {
  sets: number;
  repMin: number | null;
  repMax: number | null;
}

const TIMED = /\d+\s*(?:seconds?|secs?|s)\b/i;

/**
 * `4 / 6 to 8` is 4, 6, 8; `3 / 12` is 3, 12, 12; `2 + D / 8` ignores the drop set; max-effort
 * (`máximo`, `max`) and timed work (`20 seconds`) have no rep range. Anything else: sets from a
 * leading integer (default 3) and no reps.
 */
export function parsePrescription(text: string): Prescription {
  const slash = text.indexOf('/');
  const left = slash === -1 ? text : text.slice(0, slash);
  const right = slash === -1 ? '' : text.slice(slash + 1);
  const sets = Number(/^\s*(\d+)/.exec(left)?.[1] ?? 3);
  if (TIMED.test(right)) return { sets, repMin: null, repMax: null };
  const range = /(\d+)\s*(?:to|-|–)\s*(\d+)/i.exec(right);
  if (range) return { sets, repMin: Number(range[1]), repMax: Number(range[2]) };
  const single = /^\s*(\d+)/.exec(right);
  if (single) return { sets, repMin: Number(single[1]), repMax: Number(single[1]) };
  return { sets, repMin: null, repMax: null };
}

/** `rest: 90s` or `rest: 2 min` in seconds, or null when it cannot be read. */
export function parseRestSeconds(text: string): number | null {
  const min = /^(\d+(?:\.\d+)?)\s*(?:min|m)\b/i.exec(text.trim());
  if (min) return Math.round(Number(min[1]) * 60);
  const sec = /^(\d+)\s*(?:s|sec|seconds?)?\b/i.exec(text.trim());
  return sec ? Number(sec[1]) : null;
}

const indexCache = new WeakMap<readonly BankEntry[], Map<string, string | null>>();

function nameIndex(bank: readonly BankEntry[]): Map<string, string | null> {
  const cached = indexCache.get(bank);
  if (cached) return cached;
  const index = new Map<string, string | null>();
  for (const entry of bank) {
    for (const label of [entry.name, ...entry.aliases]) {
      const key = normalizeName(label);
      const existing = index.get(key);
      // A name that belongs to two different entries is ambiguous: refuse to guess.
      index.set(key, existing === undefined || existing === entry.id ? entry.id : null);
    }
  }
  indexCache.set(bank, index);
  return index;
}

/** The bank id for a name or alias, or null when it is unknown or ambiguous. */
export function resolveExerciseId(bank: readonly BankEntry[], name: string): string | null {
  return nameIndex(bank).get(normalizeName(name)) ?? null;
}

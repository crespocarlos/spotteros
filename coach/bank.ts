import raw from '../data/exercises.json' with { type: 'json' };
import vocab from '../scripts/exercises/vocab.ts';
import type { BankEntry, PatternMuscles } from './types.ts';

const { PATTERNS } = vocab;

export function loadBank(): BankEntry[] {
  return raw as unknown as BankEntry[];
}

/**
 * Per pattern: primary is the most common `primary[0]` (ties alphabetical);
 * secondary is every muscle in `secondary[]` of at least half of the entries.
 */
export function patternMuscles(bank: readonly BankEntry[]): Record<string, PatternMuscles> {
  const out: Record<string, PatternMuscles> = {};
  for (const pattern of PATTERNS) {
    const entries = bank.filter((e) => e.pattern === pattern);
    const primaryCounts = new Map<string, number>();
    const secondaryCounts = new Map<string, number>();
    for (const e of entries) {
      const first = e.primary[0];
      if (first) primaryCounts.set(first, (primaryCounts.get(first) ?? 0) + 1);
      for (const m of new Set(e.secondary)) {
        secondaryCounts.set(m, (secondaryCounts.get(m) ?? 0) + 1);
      }
    }
    const ranked = [...primaryCounts.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const primary = ranked[0]?.[0] ?? '';
    const secondary = [...secondaryCounts.entries()]
      .filter(([m, n]) => m !== primary && n * 2 >= entries.length)
      .map(([m]) => m)
      .sort();
    out[pattern] = { primary, secondary };
  }
  return out;
}

/** Patterns whose primary muscle is `muscle`, in PATTERNS order. */
export function patternsFor(muscle: string, muscles: Record<string, PatternMuscles>): string[] {
  return PATTERNS.filter((p) => muscles[p]?.primary === muscle);
}

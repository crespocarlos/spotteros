import { MAX_PER_WEEK } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import type { CandidateMap, Plan, PlanSlot, Violation } from '../types.ts';

/** The preference part of a rank, smaller is better: 0 liked, 1 neutral (OK, or never rated), 2 disliked. */
export function prefRank(preferences: Preferences, id: string): 0 | 1 | 2 {
  const rating = preferences.get(id);
  return rating === 1 ? 0 : rating === -1 ? 2 : 1;
}

export const isDisliked = (preferences: Preferences, id: string): boolean => preferences.get(id) === -1;

/** Every id the person rated Not for me: the `unanchor` input of the candidates. */
export const dislikedIds = (preferences: Preferences): Set<string> => new Set([...preferences].filter(([, r]) => r === -1).map(([id]) => id));

/**
 * The one definition of a wrong disliked pick, shared by the fallback, rebalance, the eval validator and the
 * prompt's wording: a slot holds an exercise the person rated Not for me while a liked or neutral candidate
 * of the same slot fits, that is, it is not used in another slot of that day and not already used
 * `MAX_PER_WEEK` times in the week. A disliked exercise with no such alternative is a correct pick.
 */
export function dislikedPicks({ plan, candidates, preferences }: { plan: Plan; candidates: CandidateMap; preferences: Preferences }): PlanSlot[] {
  if (preferences.size === 0) return [];
  return plan.slots.filter((p) => {
    if (!isDisliked(preferences, p.exerciseId)) return false;
    return fittingAlternatives(plan, candidates, preferences, p).length > 0;
  });
}

/** The liked or neutral candidates of `p`'s slot that fit it: not elsewhere in its day, under `MAX_PER_WEEK` in the week. */
function fittingAlternatives(plan: Plan, candidates: CandidateMap, preferences: Preferences, p: PlanSlot): string[] {
  const uses = new Map<string, number>();
  for (const o of plan.slots) uses.set(o.exerciseId, (uses.get(o.exerciseId) ?? 0) + 1);
  const sameDay = new Set(plan.slots.filter((o) => o.day === p.day && o !== p).map((o) => o.exerciseId));
  // The `"day:slot"` key of `slotKey` (candidates.ts imports this module, so it is spelled out here).
  return (candidates[`${p.day}:${p.slot}`] ?? []).filter((c) => c.id !== p.exerciseId && !isDisliked(preferences, c.id) && !sameDay.has(c.id) && (uses.get(c.id) ?? 0) < MAX_PER_WEEK).map((c) => c.id);
}

/** One disliked pick that `repairDisliked` moved. */
export interface DislikedRepair {
  day: number;
  slot: number;
  from: string;
  to: string;
}

/** The violations a disliked repair may not add: every hard rule, novelty and the weekly repeat. */
const GUARDED = (v: Violation): boolean => v.severity === 'hard' || v.rule === 'novelty' || v.rule === 'weekly_repeat';
const countBy = (violations: readonly Violation[]): Map<string, number> => {
  const out = new Map<string, number>();
  for (const v of violations.filter(GUARDED)) out.set(v.rule, (out.get(v.rule) ?? 0) + 1);
  return out;
};

/**
 * Move every wrong disliked pick (`dislikedPicks`) of `plan`, in place, to the best fitting liked or neutral
 * candidate (in `order`, best first) whose swap adds no hard, novelty or weekly-repeat violation (`check`
 * validates the plan as it stands). One pass in plan order; each slot changes at most once; a pick with no
 * such candidate stays. Shared by the fallback and by the model path after a plan is accepted.
 */
export function repairDisliked({
  plan,
  candidates,
  preferences,
  order,
  check,
}: {
  plan: Plan;
  candidates: CandidateMap;
  preferences: Preferences;
  /** Sorts a slot's ids, best first (the ranking of the caller). */
  order: (key: string, ids: string[]) => string[];
  /** The plan's violations as it stands (`validatePlan`). */
  check: () => readonly Violation[];
}): DislikedRepair[] {
  const repaired: DislikedRepair[] = [];
  if (preferences.size === 0) return repaired;
  for (const p of dislikedPicks({ plan, candidates, preferences })) {
    const key = `${p.day}:${p.slot}`;
    const was = p.exerciseId;
    const before = countBy(check());
    for (const id of order(key, fittingAlternatives(plan, candidates, preferences, p))) {
      p.exerciseId = id;
      const after = countBy(check());
      if ([...after].every(([rule, n]) => n <= (before.get(rule) ?? 0))) break;
      p.exerciseId = was;
    }
    if (p.exerciseId !== was) repaired.push({ day: p.day, slot: p.slot, from: was, to: p.exerciseId });
  }
  return repaired;
}

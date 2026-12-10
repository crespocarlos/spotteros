import type { Preferences } from '../history/choices.ts';
import { lastBlockSlots } from '../history/ledger.ts';
import type { AdaptResult, BankEntry, BlockRecord, CandidateMap, Plan, RatingsUsed } from '../types.ts';
import { compareRank, historyContext, rankKey, UNKNOWN_RANK } from './candidates.ts';
import { isDisliked } from './preferences.ts';

/**
 * Where the ratings changed the final plan against the newest `coach` block, for the "Used your ratings" reason:
 * - swapped out (`replaced`): an exercise of that block, disliked or a released anchor (`releasedAnchors`), that
 *   left the plan entirely (one that only moved to another slot is still in the plan and is not named);
 * - brought in (`added`): a liked pick, new to its slot, that would not have won the slot without the preference
 *   term: another of that slot's candidates ranks as well or better on the rest of `rankKey` (novelty, last use,
 *   difference), so without the rating the slot could have gone elsewhere. A liked pick that is the slot's
 *   single best without its rating (rotation would have chosen it anyway) is not credited to the ratings.
 * Nothing when there is no previous coach block. Slot order, no repeats.
 */
export function ratingsUsed({
  plan,
  candidates,
  history,
  bank,
  preferences,
  releasedAnchors = [],
}: {
  plan: Plan;
  candidates: CandidateMap;
  history: readonly BlockRecord[];
  bank: readonly BankEntry[];
  preferences: Preferences;
  releasedAnchors?: readonly string[];
}): RatingsUsed {
  if (!history.some((b) => b.source === 'coach')) return { replaced: [], added: [] };
  const lastSlots = lastBlockSlots(history);
  const inPlan = new Set(plan.slots.map((p) => p.exerciseId));
  const released = new Set(releasedAnchors);
  const replaced = Object.values(lastSlots).filter((id) => (isDisliked(preferences, id) || released.has(id)) && !inPlan.has(id));

  // The rank with every rating neutral: what the slot's order would be without the preference term.
  const neutral = historyContext(history);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const rankOf = (id: string, key: string) => {
    const entry = byId.get(id);
    return entry ? rankKey(entry, key, neutral, byId) : UNKNOWN_RANK;
  };
  const added = plan.slots
    .filter((p) => {
      const key = `${p.day}:${p.slot}`;
      if (preferences.get(p.exerciseId) !== 1 || lastSlots[key] === p.exerciseId) return false;
      const mine = rankOf(p.exerciseId, key);
      return (candidates[key] ?? []).some((c) => c.id !== p.exerciseId && compareRank(rankOf(c.id, key), mine) <= 0);
    })
    .map((p) => p.exerciseId);
  return { replaced: [...new Set(replaced)], added: [...new Set(added)] };
}

/** The adjustments with `ratings` set when the ratings changed something, left as they are otherwise. */
export function withRatings(adjustments: AdaptResult, ratings: RatingsUsed): AdaptResult {
  return ratings.replaced.length + ratings.added.length > 0 ? { ...adjustments, ratings } : adjustments;
}

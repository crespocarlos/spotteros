import { MAX_FALLBACK_SWAPS, MAX_PER_WEEK } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import type { BankEntry, BlockRecord, CandidateMap, Plan, PlanSlot, Profile, Skeleton, Violation, Warning } from '../types.ts';
import { NoValidPlanError } from '../types.ts';
import type { RankKey } from './candidates.ts';
import { compareRank, historyContext, rankKey, slotKey, UNKNOWN_RANK } from './candidates.ts';
import { isDisliked, repairDisliked } from './preferences.ts';
import { rebalance } from './rebalance.ts';
import { changedFromHistory, noveltySlots, validatePlan } from './validate-plan.ts';

/** FNV-1a, 32 bit: a stable hash of a string. */
function hash32(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** A stable 32-bit seed for a user's block. */
export function seedFor(userId: string, blockNumber: number): number {
  return hash32(`${userId}:${blockNumber}`);
}

function mulberry32(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface FallbackResult {
  plan: Plan;
  /** The skeleton with its sets adjusted to the exercises chosen (`rebalance`): the one to save and show. */
  skeleton: Skeleton;
  /** Soft violations that remain (volume outside a band cannot be fixed by swapping). */
  warnings: Violation[];
  /** Slots dropped because no exercise fits the profile: the app can tell the person. */
  unreachable: Warning[];
}

/**
 * A plan without a language model, with its sets then sized to the exercises chosen (`rebalance`). Each slot takes its best-ranked candidate; candidates that tie
 * are told apart by a generator seeded with `seed` and the slot key, so the same input and seed
 * always give the same plan. An exercise already chosen elsewhere in the week is skipped when the
 * slot has another option, which spreads the two uses of a pattern across different exercises.
 * Novelty and weekly-repeat violations are then repaired by at most 50 single-slot swaps to the
 * next-ranked candidate. A disliked exercise is chosen only when no liked or neutral candidate fits
 * (`dislikedPicks`), and a disliked pick left after the repairs is moved (`repairDisliked`) when that adds
 * no hard, novelty or weekly-repeat violation.
 * Throws `NoValidPlanError` only when a hard rule cannot be met.
 */
export function chooseDeterministic({
  skeleton,
  candidates,
  profile,
  bank,
  history = [],
  seed,
  preferences = new Map(),
}: {
  skeleton: Skeleton;
  candidates: CandidateMap;
  profile: Profile;
  bank: readonly BankEntry[];
  history?: readonly BlockRecord[];
  seed: number;
  /** The person's ratings (`loadPreferences`): liked first, disliked only when nothing else fits (`dislikedPicks`). */
  preferences?: Preferences;
}): FallbackResult {
  const ctx = historyContext(history, preferences);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const picks: PlanSlot[] = [];
  const inPlan = new Set<string>();
  const inDay = new Map<number, Set<string>>();

  const rankOf = (id: string, key: string): RankKey => {
    const entry = byId.get(id);
    return entry ? rankKey(entry, key, ctx, byId) : UNKNOWN_RANK;
  };
  const notDisliked = (c: { id: string }) => !isDisliked(preferences, c.id);
  // Uses in the week so far, counted from the picks: the liked or neutral same-day tier stays under MAX_PER_WEEK, as `dislikedPicks` defines a fit.
  const uses = new Map<string, number>();
  const underWeekly = (c: { id: string }) => (uses.get(c.id) ?? 0) < MAX_PER_WEEK;

  for (const day of skeleton.days) {
    const today = new Set<string>();
    inDay.set(day.index, today);
    for (const slot of day.slots) {
      const key = slotKey(day.index, slot.slot);
      const list = candidates[key];
      if (!list || list.length === 0) continue;
      const fresh = list.filter((c) => !inPlan.has(c.id));
      const sameDay = list.filter((c) => !today.has(c.id));
      // A disliked exercise is taken only when no other candidate fits the slot (fresh in the week, else new to the day and under the weekly limit).
      const pool = [fresh.filter(notDisliked), sameDay.filter((c) => notDisliked(c) && underWeekly(c)), fresh, sameDay].find((p) => p.length > 0) ?? list;
      const best = pool.reduce((m, c) => (compareRank(rankOf(c.id, key), rankOf(m.id, key)) < 0 ? c : m), pool[0] as (typeof pool)[number]);
      const ties = pool.filter((c) => compareRank(rankOf(c.id, key), rankOf(best.id, key)) === 0);
      const pick = ties[Math.floor(mulberry32((seed ^ hash32(key)) >>> 0)() * ties.length)] ?? best;
      picks.push({ day: day.index, slot: slot.slot, exerciseId: pick.id });
      uses.set(pick.id, (uses.get(pick.id) ?? 0) + 1);
      inPlan.add(pick.id);
      today.add(pick.id);
    }
  }

  const plan: Plan = { blockNumber: skeleton.blockNumber, slots: picks };
  const check = () => validatePlan({ plan, skeleton, candidates, profile, bank, history });

  for (let swaps = 0; swaps < MAX_FALLBACK_SWAPS; swaps++) {
    const soft = check().filter((v) => v.rule === 'novelty' || v.rule === 'weekly_repeat');
    if (soft.length === 0) break;
    if (!swapOne(plan, soft, skeleton, candidates, ctx, rankOf)) break;
  }
  repairDisliked({ plan, candidates, preferences, order: (key, ids) => [...ids].sort((x, y) => compareRank(rankOf(x, key), rankOf(y, key))), check });

  // Exercises are chosen: now size the sets to what they really train and fix the weekly volume.
  const balanced = rebalance({ skeleton, plan, candidates, profile, bank, history, allowSwaps: true, preferences });
  const violations = validatePlan({ plan: balanced.plan, skeleton: balanced.skeleton, candidates, profile, bank, history });
  const hard = violations.filter((v) => v.severity === 'hard');
  if (hard.length > 0) throw new NoValidPlanError(hard);
  return {
    plan: balanced.plan,
    skeleton: balanced.skeleton,
    warnings: violations.filter((v) => v.severity === 'soft'),
    unreachable: skeleton.warnings.filter((w) => w.code === 'unreachable'),
  };
}

/** Make one improving swap for the first fixable soft violation. Returns false when none exists. */
function swapOne(plan: Plan, soft: readonly Violation[], skeleton: Skeleton, candidates: CandidateMap, ctx: ReturnType<typeof historyContext>, rankOf: (id: string, key: string) => RankKey): boolean {
  const uses = new Map<string, number>();
  for (const p of plan.slots) uses.set(p.exerciseId, (uses.get(p.exerciseId) ?? 0) + 1);
  // Among the replacements a rule allows, a liked or neutral one before a disliked one, then by rank.
  const disliked = (id: string) => (isDisliked(ctx.preferences, id) ? 1 : 0);
  const next = (p: PlanSlot, ok: (id: string) => boolean): string | undefined => {
    const key = slotKey(p.day, p.slot);
    return [...(candidates[key] ?? [])]
      .filter((c) => c.id !== p.exerciseId && (uses.get(c.id) ?? 0) < MAX_PER_WEEK && ok(c.id))
      .sort((a, b) => disliked(a.id) - disliked(b.id) || compareRank(rankOf(a.id, key), rankOf(b.id, key)))[0]?.id;
  };

  if (soft.some((v) => v.rule === 'weekly_repeat')) {
    for (const [id, n] of uses) {
      if (n <= MAX_PER_WEEK) continue;
      for (const p of [...plan.slots].reverse().filter((x) => x.exerciseId === id)) {
        const replacement = next(p, () => true);
        if (replacement) {
          p.exerciseId = replacement;
          return true;
        }
      }
    }
  }
  if (soft.some((v) => v.rule === 'novelty')) {
    const rotating = new Set(noveltySlots(skeleton, candidates));
    for (const p of plan.slots) {
      const key = slotKey(p.day, p.slot);
      if (!rotating.has(key) || changedFromHistory(ctx, key, p.exerciseId)) continue;
      const replacement = next(p, (id) => changedFromHistory(ctx, key, id));
      if (replacement) {
        p.exerciseId = replacement;
        return true;
      }
    }
  }
  return false;
}

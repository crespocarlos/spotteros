import { patternMuscles } from '../bank.ts';
import type { BandGroup } from '../config.ts';
import { bandsFor, FREQUENCY_GROUPS, FREQUENCY_MIN_SETS, INJURY_GROUPS, MAX_PER_WEEK, NOVELTY_MIN, setsCap, WARMUP_MINUTES } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import { estimateMinutes } from '../plan/time.ts';
import { checkVolume, groupVolume, weeklyVolume } from '../plan/volume.ts';
import type { BankEntry, BlockRecord, CandidateMap, Plan, PlanDay, Profile, Role, Skeleton, Slot } from '../types.ts';
import { historyContext, slotKey } from './candidates.ts';
import { dislikedPicks, prefRank } from './preferences.ts';
import { changedFromHistory, noveltySlots, realVolume } from './validate-plan.ts';

const MAX_MOVES = 300;
/** Goals whose chest and shoulder volume comes from pressing: flyes and lateral raises are not used to top it up. */
const PRESSING_GOALS: readonly string[] = ['strength', 'powerbuilding'];
const TOP_UP_PATTERNS: readonly string[] = ['chest-fly', 'lateral-delt'];
const PRESS_PATTERNS: readonly string[] = ['horizontal-push', 'vertical-push'];
/** Floor of a slot's sets: a main lift may lose one set but is never raised, core work may drop to one set. */
const MIN_SETS: Record<Role, number> = { main: 3, secondary: 2, accessory: 2, isolation: 2, core: 1 };
/** Pull sets against push sets: below this the plan is push-heavy. */
const MIN_PULL_PUSH = 0.8;

/**
 * The planner sizes sets from the average muscles of each pattern; the exercise that is then
 * chosen trains slightly different muscles, so weekly volume on the real exercises drifts out of
 * the bands (a row that is back and biceps, a squat that is quads and glutes). This closes the gap
 * after the choice, with the exercises as given: one set more or less on a slot that is not a main
 * lift, until the weekly hard sets per muscle group sit in their bands and pulling is not far behind
 * pushing. The rules a move keeps:
 * - an exercise never gets more than 4 sets (3 for an isolation exercise in a day with a main lift), and
 *   among moves that help equally the one that leaves the fewest sets on a slot wins, so sets spread
 *   across a group's slots before one is stacked;
 * - for strength and powerbuilding, a fly or a lateral raise is never given a set while the week has a
 *   pressing slot (chest and shoulder volume comes from presses);
 * - a move never pushes a day further over its budget: it is accepted when the day ends within the
 *   time budget, or when the day's minutes do not increase (a day trimmed over its budget stays as it was);
 * - for each injury, the groups of the injured region (`INJURY_GROUPS`) are never raised above their band
 *   minimum (a group already above it is never raised at all).
 * With `allowSwaps` it may also swap a slot to another candidate, never an anchored or single-candidate
 * slot and never breaking the one-per-day, twice-a-week or novelty rules, never to a less liked exercise
 * (`prefRank`) and never adding a wrong disliked pick (`dislikedPicks`); the candidates are tried in rank
 * order, so of equal moves the better-liked wins. A moves-only greedy search:
 * deterministic, and it stops when no single move helps, which can leave a band missed when the equipment
 * cannot reach it (the skeleton keeps that as a warning).
 */
export function rebalance({
  skeleton,
  plan,
  candidates,
  profile,
  bank,
  history = [],
  allowSwaps,
  preferences = new Map(),
}: {
  skeleton: Skeleton;
  plan: Plan;
  candidates: CandidateMap;
  profile: Profile;
  bank: readonly BankEntry[];
  history?: readonly BlockRecord[];
  allowSwaps: boolean;
  /** The person's ratings: a swap never adds a wrong disliked pick (`dislikedPicks`). */
  preferences?: Preferences;
}): { skeleton: Skeleton; plan: Plan } {
  const days = skeleton.days.map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s })) }));
  const work: Skeleton = { ...skeleton, days };
  const slots = plan.slots.map((p) => ({ ...p }));
  const current = (): Plan => ({ ...plan, slots });
  const bands = bandsFor(profile, skeleton.applied.setsScale ?? 1);
  const budget = profile.session_minutes - WARMUP_MINUTES;
  const byId = new Map(bank.map((e) => [e.id, e]));
  const ctx = historyContext(history, preferences);
  const wrongDisliked = (): number => dislikedPicks({ plan: current(), candidates, preferences }).length;

  // The exercise in each slot, kept up to date by the moves, so the cost needs no search.
  const pick = new Map(slots.map((p) => [slotKey(p.day, p.slot), p.exerciseId]));
  const coreDays = days.filter((d) => d.kind === 'core');
  /** Weekly sets per banded group for the exercises in place (core days). */
  const groupsNow = (): Record<BandGroup, number> => {
    const real: Record<string, number> = {};
    for (const day of coreDays) {
      for (const slot of day.slots) {
        const entry = byId.get(pick.get(slotKey(day.index, slot.slot)) ?? '');
        if (!entry) continue;
        entry.primary.forEach((m, i) => {
          real[m] = (real[m] ?? 0) + slot.sets * (i === 0 ? 1 : 0.5);
        });
        for (const m of entry.secondary) real[m] = (real[m] ?? 0) + slot.sets * 0.5;
      }
    }
    return groupVolume(real);
  };
  const cost = (): number => {
    const real: Record<string, number> = {};
    const perDay: Record<string, number>[] = [];
    for (const day of coreDays) {
      const dayReal: Record<string, number> = {};
      for (const slot of day.slots) {
        const entry = byId.get(pick.get(slotKey(day.index, slot.slot)) ?? '');
        if (!entry) continue;
        entry.primary.forEach((m, i) => {
          dayReal[m] = (dayReal[m] ?? 0) + slot.sets * (i === 0 ? 1 : 0.5);
        });
        for (const m of entry.secondary) dayReal[m] = (dayReal[m] ?? 0) + slot.sets * 0.5;
      }
      for (const [m, n] of Object.entries(dayReal)) real[m] = (real[m] ?? 0) + n;
      perDay.push(groupVolume(dayReal));
    }
    let total = checkVolume(groupVolume(real), bands).reduce((n, m) => n + Math.max(m.min - m.volume, m.volume - m.max), 0);
    const push = (real.Chest ?? 0) + (real['Front-Delts'] ?? 0);
    const pull = (real.Lats ?? 0) + (real['Upper-Back'] ?? 0) + (real['Rear-Delts'] ?? 0);
    if (push > 0) total += Math.max(0, MIN_PULL_PUSH * push - pull);
    // Each major muscle on two separate days (when the week has two or more).
    if (coreDays.length >= 2) {
      for (const group of FREQUENCY_GROUPS) {
        const trained = perDay.filter((d) => (d[group] ?? 0) >= FREQUENCY_MIN_SETS).length;
        total += Math.max(0, 2 - trained) * 2;
      }
    }
    return total;
  };
  /** Sum of squared sets: of two equally helpful moves, the lower one is the more even spread. */
  const spread = (): number => coreDays.reduce((n, d) => n + d.slots.reduce((m, s) => m + s.sets * s.sets, 0), 0);

  const injured = [...new Set(profile.injuries.flatMap((i) => INJURY_GROUPS[i] ?? []))];
  /** Whether a change leaves the injured groups no higher than the band minimum allows (or than they were). */
  const injuredOk = (before: Record<BandGroup, number>): boolean => {
    if (injured.length === 0) return true;
    const after = groupsNow();
    return injured.every((g) => after[g] <= Math.max(bands[g].min, before[g]) + 1e-9);
  };
  const pressing = coreDays.some((d) => d.slots.some((s) => PRESS_PATTERNS.includes(s.pattern)));
  /** A fly or a lateral raise is not given sets to fill chest or shoulder volume when a press is in the week (strength, powerbuilding). */
  const topUpBlocked = (slot: Slot): boolean => PRESSING_GOALS.includes(profile.goal) && pressing && TOP_UP_PATTERNS.includes(slot.pattern);
  const capFor = (day: PlanDay, slot: Slot): number =>
    setsCap(
      slot.role,
      day.slots.some((s) => s.role === 'main'),
    );
  /** A day ends within the budget, or no longer than it was: a move never pushes a day further over its budget. */
  const dayFits = (day: PlanDay, minutesBefore: number): boolean => {
    const after = estimateMinutes(day.slots);
    return after <= budget + 1e-9 || after <= minutesBefore + 1e-9;
  };

  const noveltyHolds = (): boolean => {
    if (history.length === 0) return true;
    const rotating = noveltySlots(work, candidates);
    if (rotating.length === 0) return true;
    const changed = rotating.filter((k) => {
      const p = slots.find((s) => slotKey(s.day, s.slot) === k);
      return p ? changedFromHistory(ctx, k, p.exerciseId) : false;
    }).length;
    return changed / rotating.length >= NOVELTY_MIN - 1e-9;
  };
  const swapsOk = (): boolean => {
    const uses = new Map<string, number>();
    for (const p of slots) uses.set(p.exerciseId, (uses.get(p.exerciseId) ?? 0) + 1);
    if ([...uses.values()].some((n) => n > MAX_PER_WEEK)) return false;
    return days.every((d) => {
      const ids = slots.filter((p) => p.day === d.index).map((p) => p.exerciseId);
      return new Set(ids).size === ids.length;
    });
  };

  let best = cost();
  for (let move = 0; move < MAX_MOVES && best > 1e-9; move++) {
    let chosen: (() => void) | null = null;
    let chosenCost = best;
    let chosenSpread = Number.POSITIVE_INFINITY;
    const before = groupsNow();
    /** Try a move: it counts when it lowers the cost, or ties the best so far with a more even spread of sets. */
    const tryMove = (apply: () => void, undo: () => void, valid: () => boolean = () => true) => {
      apply();
      const ok = valid();
      const c = ok ? cost() : Number.POSITIVE_INFINITY;
      const sp = ok ? spread() : Number.POSITIVE_INFINITY;
      undo();
      if (c < chosenCost - 1e-9 || (chosen !== null && Math.abs(c - chosenCost) <= 1e-9 && sp < chosenSpread)) {
        chosenCost = c;
        chosenSpread = sp;
        chosen = apply;
      }
    };

    for (const day of days) {
      if (day.kind !== 'core') continue;
      for (const slot of day.slots) {
        const was = slot.sets;
        if (slot.role !== 'main' && was < capFor(day, slot) && !topUpBlocked(slot)) {
          const minutes = estimateMinutes(day.slots);
          tryMove(
            () => {
              slot.sets = was + 1;
            },
            () => {
              slot.sets = was;
            },
            () => dayFits(day, minutes) && injuredOk(before),
          );
        }
        if (was > MIN_SETS[slot.role]) {
          tryMove(
            () => {
              slot.sets = was - 1;
            },
            () => {
              slot.sets = was;
            },
          );
        }
      }
    }
    if (chosen === null) {
      // One set moved from one slot to another (any day, the same day included): shifts volume between muscles at a constant number of sets.
      const core = days.filter((d) => d.kind === 'core').flatMap((day) => day.slots.map((slot) => ({ day, slot })));
      for (const from of core) {
        for (const to of core) {
          if (from.slot === to.slot || to.slot.role === 'main' || topUpBlocked(to.slot)) continue;
          const [a, b] = [from.slot.sets, to.slot.sets];
          if (a <= MIN_SETS[from.slot.role] || b >= capFor(to.day, to.slot)) continue;
          const minutes = estimateMinutes(to.day.slots);
          tryMove(
            () => {
              from.slot.sets = a - 1;
              to.slot.sets = b + 1;
            },
            () => {
              from.slot.sets = a;
              to.slot.sets = b;
            },
            () => dayFits(to.day, minutes) && injuredOk(before),
          );
        }
      }
    }
    if (chosen === null && allowSwaps) {
      const dislikedBefore = wrongDisliked();
      for (const p of slots) {
        const list = candidates[slotKey(p.day, p.slot)] ?? [];
        // A slot with one candidate (an anchored main lift, or the only exercise that fits) has nothing to swap to.
        if (list.length < 2 || list.some((c) => c.anchor)) continue;
        const was = p.exerciseId;
        for (const c of list) {
          // A swap never trades an exercise for a less liked one: volume is fixed among equally liked or better.
          if (c.id === was || !byId.has(c.id) || prefRank(preferences, c.id) > prefRank(preferences, was)) continue;
          tryMove(
            () => {
              p.exerciseId = c.id;
              pick.set(slotKey(p.day, p.slot), c.id);
            },
            () => {
              p.exerciseId = was;
              pick.set(slotKey(p.day, p.slot), was);
            },
            () => swapsOk() && noveltyHolds() && injuredOk(before) && wrongDisliked() <= dislikedBefore,
          );
        }
      }
    }
    if (chosen === null) break;
    (chosen as () => void)();
    best = chosenCost;
  }

  const muscles = patternMuscles(bank);
  for (const day of days) day.estimatedMinutes = estimateMinutes(day.slots);
  const real = realVolume(current(), bank, work);
  const warnings = [
    ...skeleton.warnings.filter((w) => w.code !== 'volume_band'),
    ...checkVolume(groupVolume(real), bands).map((miss) => ({
      code: 'volume_band' as const,
      group: miss.group,
      volume: miss.volume,
      min: miss.min,
      max: miss.max,
      message: `${miss.group} gets ${miss.volume} hard sets a week with these exercises; the band is ${miss.min} to ${miss.max}.`,
    })),
  ];
  return {
    skeleton: {
      ...work,
      weeklyVolume: weeklyVolume(
        days.filter((d) => d.kind === 'core'),
        muscles,
      ),
      warnings,
    },
    plan: current(),
  };
}

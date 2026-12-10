import { bandsFor, INJURY_BLOCKS, MAX_PER_WEEK, MIN_ROTATION_POOL, NOVELTY_MIN, WARMUP_MINUTES } from '../config.ts';
import { estimateMinutes } from '../plan/time.ts';
import { checkVolume, groupVolume } from '../plan/volume.ts';
import type { BankEntry, BlockRecord, CandidateMap, Plan, Profile, Skeleton, Violation } from '../types.ts';
import type { HistoryContext } from './candidates.ts';
import { historyContext, slotKey } from './candidates.ts';

/**
 * Whether choosing `id` in slot `key` counts as a change from the history: against the newest
 * `coach` block's exercise in that slot, or, when only backfilled blocks exist (their day layout
 * differs), against the exercises used in the newest two blocks.
 */
export function changedFromHistory(ctx: HistoryContext, key: string, id: string): boolean {
  // A slot the newest coach block did not have (a different layout) has nothing to compare with,
  // so it is measured against the exercises used recently, like the legacy path.
  if (ctx.hasCoachBlock && key in ctx.lastSlots) return ctx.lastSlots[key] !== id;
  return !ctx.recent.has(id);
}

/** Rotating slots that count towards the novelty target: `rotate` with enough candidates. */
export function noveltySlots(skeleton: Skeleton, candidates: CandidateMap): string[] {
  return skeleton.days.flatMap((d) => d.slots.filter((s) => s.rotation === 'rotate' && (candidates[slotKey(d.index, s.slot)]?.length ?? 0) >= MIN_ROTATION_POOL).map((s) => slotKey(d.index, s.slot)));
}

/**
 * Hard sets per muscle for the exercises actually chosen, on the core days: `sets` for the first
 * primary muscle, half for every other primary and every secondary muscle. Sets come from the
 * skeleton, since a plan only names exercises.
 */
export function realVolume(plan: Plan, bank: readonly BankEntry[], skeleton: Skeleton): Record<string, number> {
  const byId = new Map(bank.map((e) => [e.id, e]));
  const out: Record<string, number> = {};
  for (const day of skeleton.days) {
    if (day.kind !== 'core') continue;
    for (const slot of day.slots) {
      const chosen = plan.slots.find((p) => p.day === day.index && p.slot === slot.slot);
      const entry = chosen ? byId.get(chosen.exerciseId) : undefined;
      if (!entry) continue;
      entry.primary.forEach((m, i) => {
        out[m] = (out[m] ?? 0) + slot.sets * (i === 0 ? 1 : 0.5);
      });
      for (const m of entry.secondary) out[m] = (out[m] ?? 0) + slot.sets * 0.5;
    }
  }
  return out;
}

/**
 * Check a chosen plan. Hard violations break safety or structure (`slot_filled`,
 * `from_candidates`, `equipment`, `injury`, `time`, `core_last`, `block_number`); soft ones
 * lower quality (`volume`, `novelty`, `weekly_repeat`). `equipment` and `injury` are recomputed
 * from the bank and the injury table, not from the candidate lists, so a bug in the pool filter
 * cannot hide itself. To add a rule, add it here with a test and a severity.
 */
export function validatePlan({
  plan,
  skeleton,
  candidates,
  profile,
  bank,
  history = [],
}: {
  plan: Plan;
  skeleton: Skeleton;
  candidates: CandidateMap;
  profile: Profile;
  bank: readonly BankEntry[];
  history?: readonly BlockRecord[];
}): Violation[] {
  const hard: Violation[] = [];
  const soft: Violation[] = [];
  const add = (v: Violation) => (v.severity === 'hard' ? hard : soft).push(v);
  const byId = new Map(bank.map((e) => [e.id, e]));
  const have = new Set(profile.equipment);
  const avoid = new Set(profile.avoid_equipment);
  const blocked = new Set(profile.injuries.flatMap((i) => INJURY_BLOCKS[i] ?? []));

  if (plan.blockNumber !== skeleton.blockNumber) {
    add({ rule: 'block_number', severity: 'hard', day: null, slot: null, detail: `plan is for block ${plan.blockNumber}, expected ${skeleton.blockNumber}` });
  }

  const chosenAt = new Map<string, string[]>();
  for (const p of plan.slots) {
    const k = slotKey(p.day, p.slot);
    chosenAt.set(k, [...(chosenAt.get(k) ?? []), p.exerciseId]);
  }
  const known = new Set(skeleton.days.flatMap((d) => d.slots.map((s) => slotKey(d.index, s.slot))));
  for (const p of plan.slots) {
    if (!known.has(slotKey(p.day, p.slot))) {
      add({ rule: 'slot_filled', severity: 'hard', day: p.day, slot: p.slot, detail: 'the plan fills a slot the skeleton does not have' });
    }
  }

  const timeWarned = new Set(skeleton.warnings.filter((w) => w.code === 'time_trim').map((w) => w.day));
  const budget = profile.session_minutes - WARMUP_MINUTES;

  for (const day of skeleton.days) {
    for (const slot of day.slots) {
      const k = slotKey(day.index, slot.slot);
      const where = { day: day.index, slot: slot.slot };
      const chosen = chosenAt.get(k) ?? [];
      if (chosen.length === 0) {
        add({ rule: 'slot_filled', severity: 'hard', ...where, detail: `${day.title} slot ${slot.slot} (${slot.pattern}) has no exercise` });
        continue;
      }
      if (chosen.length > 1) {
        add({ rule: 'slot_filled', severity: 'hard', ...where, detail: `${day.title} slot ${slot.slot} is filled ${chosen.length} times` });
      }
      const id = chosen[0] as string;
      const allowed = candidates[k];
      if (!allowed) {
        add({ rule: 'slot_filled', severity: 'hard', ...where, detail: `${day.title} slot ${slot.slot} has no candidates` });
      } else if (!allowed.some((c) => c.id === id)) {
        add({ rule: 'from_candidates', severity: 'hard', ...where, detail: `${id} is not one of the candidates for ${day.title} slot ${slot.slot}` });
      }
      const entry = byId.get(id);
      if (!entry) {
        add({ rule: 'from_candidates', severity: 'hard', ...where, detail: `${id} is not in the exercise bank` });
        continue;
      }
      const missing = entry.equipment.filter((e) => !have.has(e) || avoid.has(e));
      if (missing.length > 0) {
        add({ rule: 'equipment', severity: 'hard', ...where, detail: `${id} needs ${missing.join(', ')}, which this profile lacks or avoids` });
      }
      const hits = entry.contra.filter((t) => blocked.has(t));
      if (hits.length > 0) {
        add({ rule: 'injury', severity: 'hard', ...where, detail: `${id} is tagged ${hits.join(', ')}, blocked by this profile's injuries` });
      }
    }

    const roles = day.slots.map((s) => s.role);
    const firstCore = roles.indexOf('core');
    const coreCount = roles.filter((r) => r === 'core').length;
    if (coreCount === 0 || roles.slice(firstCore).some((r) => r !== 'core')) {
      add({ rule: 'core_last', severity: 'hard', day: day.index, slot: null, detail: `${day.title} must end with its core slots` });
    }

    const minutes = estimateMinutes(day.slots);
    if (minutes > budget + 1e-9 && !timeWarned.has(day.index)) {
      add({ rule: 'time', severity: 'hard', day: day.index, slot: null, detail: `${day.title} takes ${minutes.toFixed(1)} minutes, over the ${budget}-minute budget` });
    }
  }

  // Soft: quality.
  const bands = bandsFor(profile, skeleton.applied.setsScale ?? 1);
  for (const miss of checkVolume(groupVolume(realVolume(plan, bank, skeleton)), bands)) {
    add({ rule: 'volume', severity: 'soft', day: null, slot: null, detail: `${miss.group} gets ${miss.volume} hard sets a week with these exercises; the band is ${miss.min} to ${miss.max}` });
  }

  const ctx = historyContext(history);
  if (history.length > 0) {
    const rotating = noveltySlots(skeleton, candidates);
    const changed = rotating.filter((k) => {
      const id = chosenAt.get(k)?.[0];
      return id !== undefined && changedFromHistory(ctx, k, id);
    });
    if (rotating.length > 0 && changed.length / rotating.length < NOVELTY_MIN - 1e-9) {
      add({
        rule: 'novelty',
        severity: 'soft',
        day: null,
        slot: null,
        detail: `${changed.length} of ${rotating.length} rotating slots changed (${Math.round((100 * changed.length) / rotating.length)}%); at least ${NOVELTY_MIN * 100}% should`,
      });
    }
  }

  const uses = new Map<string, number>();
  for (const p of plan.slots) uses.set(p.exerciseId, (uses.get(p.exerciseId) ?? 0) + 1);
  for (const [id, n] of uses) {
    if (n > MAX_PER_WEEK) {
      add({ rule: 'weekly_repeat', severity: 'soft', day: null, slot: null, detail: `${id} is used ${n} times in the week; at most ${MAX_PER_WEEK}` });
    }
  }

  return [...hard, ...soft];
}

import { loadBank, patternMuscles } from '../bank.ts';
import { BAND_GROUPS } from '../config.ts';
import type { Preferences } from '../history/choices.ts';
import { estimateMinutes } from '../plan/time.ts';
import { GROUP_MUSCLES, weeklyVolume } from '../plan/volume.ts';
import type { BankEntry, BlockRecord, PlanDay, Profile, Skeleton, Unfillable, Warning } from '../types.ts';
import type { CandidateResult } from './candidates.ts';
import { buildCandidates } from './candidates.ts';

/** The banded muscle groups a pattern trains (primary or secondary). */
export function groupsTrainedBy(pattern: string, bank: readonly BankEntry[] = loadBank()): string[] {
  const m = patternMuscles(bank)[pattern];
  if (!m) return [];
  const muscles = [m.primary, ...m.secondary];
  return BAND_GROUPS.filter((g) => GROUP_MUSCLES[g].some((x) => muscles.includes(x)));
}

/**
 * Remove the slots nothing can fill. A `core` slot is removed too when the day keeps another core
 * slot; the last core slot of a day stays (the validator then reports the day as unfillable).
 * Every unfillable slot becomes an `unreachable` warning that names the pattern and the muscle
 * groups that lose volume. Pure: slots are renumbered from 0, minutes and weekly volume recomputed.
 */
export function repairSkeleton(skeleton: Skeleton, unfillable: readonly Unfillable[], bank: readonly BankEntry[] = loadBank()): { skeleton: Skeleton; warnings: Warning[] } {
  const warnings: Warning[] = [];
  const muscles = patternMuscles(bank);

  const days: PlanDay[] = skeleton.days.map((day) => {
    const broken = new Set(unfillable.filter((u) => u.day === day.index).map((u) => u.slot));
    const fillableCore = day.slots.filter((s) => s.role === 'core' && !broken.has(s.slot)).length;
    const drop = new Set<number>();
    for (const slot of day.slots) {
      if (!broken.has(slot.slot)) continue;
      const lastCore = slot.role === 'core' && fillableCore === 0;
      const groups = groupsTrainedBy(slot.pattern, bank);
      warnings.push({
        code: 'unreachable',
        day: day.index,
        pattern: slot.pattern,
        message: `${day.title}: no ${slot.pattern} exercise fits this profile, so the slot ${lastCore ? 'stays empty' : 'was dropped'}; ${groups.join(', ') || 'no muscle group'} ${groups.length > 1 ? 'lose' : 'loses'} volume.`,
      });
      if (!lastCore) drop.add(slot.slot);
    }
    const slots = day.slots.filter((s) => !drop.has(s.slot)).map((s, i) => ({ ...s, slot: i }));
    return { ...day, slots, estimatedMinutes: estimateMinutes(slots) };
  });

  const repaired: Skeleton = {
    ...skeleton,
    days,
    weeklyVolume: weeklyVolume(
      days.filter((d) => d.kind === 'core'),
      muscles,
    ),
    warnings: [...skeleton.warnings, ...warnings],
  };
  return { skeleton: repaired, warnings };
}

/**
 * Build candidates, repair the skeleton, then build candidates again on the repaired skeleton, so
 * the candidate keys match the renumbered slots. `unfillable` lists what is still empty (a day's
 * last core slot); `warnings` holds the `unreachable` warnings for dropped slots and the
 * `pool_starved` warnings for slots that cannot rotate.
 */
export function prepareSkeleton(input: {
  skeleton: Skeleton;
  profile: Profile;
  bank: readonly BankEntry[];
  history?: readonly BlockRecord[];
  stalled?: ReadonlySet<string>;
  dropCandidates?: ReadonlySet<string>;
  stableMains?: boolean;
  preferences?: Preferences;
  unanchor?: ReadonlySet<string>;
}): CandidateResult & { skeleton: Skeleton } {
  const first = buildCandidates(input);
  const repaired = repairSkeleton(input.skeleton, first.unfillable, input.bank);
  const second = buildCandidates({ ...input, skeleton: repaired.skeleton });
  return { ...second, warnings: [...repaired.warnings, ...second.warnings], skeleton: repaired.skeleton };
}

import { patternMuscles } from '../bank.ts';
import type { BandGroup } from '../config.ts';
import { BAND_GROUPS, bandsFor, RETURNING_MIN_SETS, RETURNING_SETS_SCALE, STABLE_MAIN_PATTERNS, setsCap, WARMUP_MINUTES } from '../config.ts';
import type { Adjustments, BankEntry, DayTemplate, PatternMuscles, Phase, PlanDay, ProfileInput, Skeleton, Slot, Warning } from '../types.ts';
import { repRange, restSeconds, weekPlan } from './phase.ts';
import { buildBonusDay, hasBonusDay, templateFor } from './split.ts';
import { estimateMinutes, trimToBudget } from './time.ts';
import { checkVolume, GROUP_MUSCLES, groupVolume, weeklyVolume } from './volume.ts';

const MIN_BALANCE_SETS = 2;
const MAX_BALANCE_PASSES = 12;

function toDay(template: DayTemplate, index: number, phase: Phase, goal: ProfileInput['goal'], sessionMinutes: number): PlanDay {
  const slots: Slot[] = template.slots.map((s, slot) => {
    const [repMin, repMax] = repRange(s.role, phase, goal);
    return {
      slot,
      role: s.role,
      pattern: s.pattern,
      sets: s.sets,
      repMin,
      repMax,
      restSeconds: restSeconds(s.role, phase, goal, sessionMinutes),
      rotation: s.role === 'main' && phase !== 'variation' ? 'anchor' : 'rotate',
    };
  });
  return { index, title: template.title, kind: template.kind, slots, estimatedMinutes: 0 };
}

function groupOf(pattern: string, muscles: Record<string, PatternMuscles>): BandGroup | null {
  const primary = muscles[pattern]?.primary;
  return BAND_GROUPS.find((g) => primary !== undefined && GROUP_MUSCLES[g].includes(primary)) ?? null;
}

/** `removeLowestPriorityAccessory`: drop the last accessory slot of each day. */
function removeLowestAccessory(days: PlanDay[]): void {
  for (const day of days) {
    const last = day.slots.map((s) => s.role).lastIndexOf('accessory');
    if (last >= 0) day.slots.splice(last, 1);
    day.slots.forEach((s, i) => {
      s.slot = i;
    });
  }
}

/** `extraAccessorySets`: add `count` sets in total, one per accessory slot from the first day on. */
function addExtraSets(days: PlanDay[], count: number): number {
  let extra = count;
  const accessories = days.flatMap((d) => d.slots.filter((s) => s.role === 'accessory'));
  while (extra > 0 && accessories.some((s) => s.sets < capOf(days, s))) {
    for (const s of accessories) {
      if (extra > 0 && s.sets < capOf(days, s)) {
        s.sets += 1;
        extra -= 1;
      }
    }
  }
  return count - extra;
}

/** Candidate slots that train `group`: isolation first, then accessory, then a secondary lift (a main lift is never adjusted). */
function adjustable(days: PlanDay[], group: BandGroup, muscles: Record<string, PatternMuscles>): Slot[] {
  const all = days.flatMap((d) => d.slots).filter((s) => groupOf(s.pattern, muscles) === group);
  return [...all.filter((s) => s.role === 'isolation'), ...all.filter((s) => s.role === 'accessory'), ...all.filter((s) => s.role === 'secondary')];
}

/**
 * A beginner's or returning lifter's main lift is a stable bilateral one (`STABLE_MAIN_PATTERNS`): when a day's main
 * pattern is not (an overhead press), it trades patterns with a secondary slot that is, so the press is the secondary lift.
 */
function stabilizeMains(days: PlanDay[]): void {
  for (const day of days) {
    const main = day.slots.find((s) => s.role === 'main');
    if (!main || STABLE_MAIN_PATTERNS.includes(main.pattern)) continue;
    const swap = day.slots.find((s) => s.role === 'secondary' && STABLE_MAIN_PATTERNS.includes(s.pattern));
    if (swap) [main.pattern, swap.pattern] = [swap.pattern, main.pattern];
  }
}

/** Scale every slot's sets to `scale` of the usual (rounded, never under the minimum): the lighter start of a returning block. */
function scaleSets(days: PlanDay[], scale: number): void {
  for (const day of days) {
    for (const s of day.slots) s.sets = Math.min(s.sets, Math.max(s.role === 'core' ? 1 : RETURNING_MIN_SETS, Math.round(s.sets * scale)));
  }
}

/** The most sets a slot may be balanced up to (`setsCap`: four, or three for an isolation exercise in a day with a main lift). */
function capOf(days: PlanDay[], slot: Slot): number {
  const day = days.find((d) => d.slots.includes(slot));
  return setsCap(slot.role, day?.slots.some((s) => s.role === 'main') ?? false);
}

function balance(days: PlanDay[], muscles: Record<string, PatternMuscles>, bands: ReturnType<typeof bandsFor>): void {
  for (let pass = 0; pass < MAX_BALANCE_PASSES; pass++) {
    let changed = false;
    for (const group of BAND_GROUPS) {
      const { min, max } = bands[group];
      const volume = () => groupVolume(weeklyVolume(days, muscles))[group];
      if (volume() < min) {
        const slot = adjustable(days, group, muscles)
          .filter((s) => s.sets < capOf(days, s))
          .sort((a, b) => a.sets - b.sets)[0];
        if (slot) {
          slot.sets += 1;
          changed = true;
        }
      } else if (volume() > max) {
        const slot = adjustable(days, group, muscles)
          .filter((s) => s.sets > MIN_BALANCE_SETS)
          .sort((a, b) => b.sets - a.sets)[0];
        if (slot) {
          slot.sets -= 1;
          changed = true;
        }
      }
    }
    if (!changed) return;
  }
}

export interface BuildSkeletonInput {
  profile: ProfileInput;
  phase: Phase;
  blockNumber: number;
  bank: readonly BankEntry[];
  adjustments?: Adjustments;
  /** Weeks in the block (`blockWeeks(process.env.COACH_BLOCK_WEEKS)`); four when omitted. */
  blockWeeks?: number;
}

/**
 * Build the block skeleton: pattern slots, sets, reps, rest, weeks, estimated minutes and
 * weekly volume. Volume is measured on the core days; the bonus day is optional extra work.
 */
export function buildSkeleton(input: BuildSkeletonInput): Skeleton {
  const { profile, phase, blockNumber, bank } = input;
  const adjustments = input.adjustments ?? {};
  const muscles = patternMuscles(bank);
  const setsScale = adjustments.returning ? RETURNING_SETS_SCALE : 1;
  const bands = bandsFor(profile, setsScale);
  if (!Number.isInteger(profile.days_min) || !Number.isInteger(profile.days_max) || profile.days_min < 1 || profile.days_max < profile.days_min || !Number.isFinite(profile.session_minutes)) {
    throw new Error(`buildSkeleton: invalid profile (days_min ${profile.days_min}, days_max ${profile.days_max}, session_minutes ${profile.session_minutes})`);
  }
  const budget = profile.session_minutes - WARMUP_MINUTES;

  const warnings: Warning[] = [];
  const finish = (day: PlanDay) => {
    day.slots = trimToBudget(day.slots, budget);
    day.estimatedMinutes = estimateMinutes(day.slots);
    if (day.estimatedMinutes > budget + 1e-9) {
      warnings.push({
        code: 'time_trim',
        day: day.index,
        message: `${day.title} is ${day.estimatedMinutes.toFixed(1)} minutes, over the ${budget}-minute budget even after trimming.`,
      });
    }
  };

  const coreDays = templateFor(profile.days_min).map((t, i) => toDay(t, i, phase, profile.goal, profile.session_minutes));
  if (profile.experience === 'beginner' || adjustments.returning) stabilizeMains(coreDays);
  if (adjustments.removeLowestPriorityAccessory) removeLowestAccessory(coreDays);
  if (setsScale < 1) scaleSets(coreDays, setsScale);
  balance(coreDays, muscles, bands);
  // Extra sets go in after balancing, so a band cap cannot quietly take them back.
  const extraSets = addExtraSets(coreDays, adjustments.extraAccessorySets ?? 0);
  for (const day of coreDays) finish(day);

  // The bonus day targets the groups lowest after trimming, which is what the bands are checked on.
  const days: PlanDay[] = [...coreDays];
  const bonusAvailable = hasBonusDay(profile.days_min, profile.days_max);
  if (bonusAvailable && !adjustments.dropBonusDay) {
    const bonus = toDay(buildBonusDay(coreDays, muscles, bands, bank), coreDays.length, phase, profile.goal, profile.session_minutes);
    if (adjustments.removeLowestPriorityAccessory) removeLowestAccessory([bonus]);
    if (setsScale < 1) scaleSets([bonus], setsScale);
    finish(bonus);
    days.push(bonus);
  }

  const volume = weeklyVolume(
    days.filter((d) => d.kind === 'core'),
    muscles,
  );
  for (const miss of checkVolume(groupVolume(volume), bands)) {
    warnings.push({
      code: 'volume_band',
      group: miss.group,
      volume: miss.volume,
      min: miss.min,
      max: miss.max,
      message: `${miss.group} gets ${miss.volume} hard sets a week; the band is ${miss.min} to ${miss.max}.`,
    });
  }

  const weeks = weekPlan(input.blockWeeks);
  // An early deload also lightens the week before the last one; a block of two weeks has no spare build week to lighten.
  if (adjustments.earlyDeload && weeks.length >= 3) {
    const deload = weeks[weeks.length - 1];
    const before = weeks[weeks.length - 2];
    if (deload && before) {
      before.kind = 'deload';
      before.setsMultiplier = deload.setsMultiplier;
      before.loadMultiplier = deload.loadMultiplier;
    }
  }

  return {
    phase,
    blockNumber,
    days,
    weeks,
    weeklyVolume: volume,
    warnings,
    applied: { bonusDayDropped: bonusAvailable && adjustments.dropBonusDay === true, extraSets, ...(setsScale < 1 ? { setsScale } : {}) },
  };
}

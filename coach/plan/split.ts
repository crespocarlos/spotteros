import vocab from '../../scripts/exercises/vocab.ts';
import { patternsFor } from '../bank.ts';
import type { BandGroup } from '../config.ts';
import { BAND_GROUPS, ISOLATION_PATTERNS } from '../config.ts';
import type { Band, BankEntry, DayTemplate, PatternMuscles, PlanDay, SlotTemplate } from '../types.ts';
import { GROUP_MUSCLES, groupVolume, weeklyVolume } from './volume.ts';

const PATTERNS: readonly string[] = vocab.PATTERNS;

const t = (role: SlotTemplate['role'], pattern: string, sets: number): SlotTemplate => ({ role, pattern, sets });

const core = (a: string, b: string): SlotTemplate[] => [t('core', a, 2), t('core', b, 2)];

/**
 * Starting templates, checked against the real bank for in-band weekly volume. A day has at
 * most one main and one secondary lift besides core work: protected slots must still fit a
 * 45-minute session with the longer intensity rests, and accessory slots can be trimmed.
 */
const FULL_BODY_A: DayTemplate = {
  title: 'Full Body A',
  kind: 'core',
  slots: [
    t('main', 'squat', 4),
    t('secondary', 'horizontal-push', 3),
    t('accessory', 'vertical-pull', 3),
    t('accessory', 'knee-flexion', 3),
    t('isolation', 'lateral-delt', 3),
    t('isolation', 'elbow-flexion', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};
const FULL_BODY_B: DayTemplate = {
  title: 'Full Body B',
  kind: 'core',
  slots: [
    t('main', 'hinge', 4),
    t('secondary', 'vertical-push', 3),
    t('accessory', 'horizontal-pull', 3),
    t('accessory', 'single-leg', 3),
    t('isolation', 'rear-delt', 3),
    t('isolation', 'elbow-extension', 3),
    ...core('core-anti-rotation', 'core-lateral'),
  ],
};
/** Two days: full body twice, so each major muscle is trained on both (B presses horizontally too). */
const FULL_BODY_B2: DayTemplate = {
  title: 'Full Body B',
  kind: 'core',
  slots: [
    t('main', 'hinge', 4),
    t('secondary', 'horizontal-push', 3),
    t('accessory', 'horizontal-pull', 3),
    t('accessory', 'single-leg', 3),
    t('accessory', 'vertical-push', 3),
    t('isolation', 'rear-delt', 3),
    t('isolation', 'elbow-extension', 3),
    ...core('core-anti-rotation', 'core-lateral'),
  ],
};
const FULL_BODY_C: DayTemplate = {
  title: 'Full Body C',
  kind: 'core',
  slots: [
    t('main', 'horizontal-push', 4),
    t('secondary', 'squat', 3),
    t('accessory', 'horizontal-pull', 3),
    t('accessory', 'knee-flexion', 4),
    t('isolation', 'chest-fly', 3),
    t('isolation', 'elbow-flexion', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};
/** Single-day plan: one pass over the major patterns. Only one secondary lift, so its protected slots fit a 45-minute session. */
const FULL_BODY_ONLY: DayTemplate = {
  title: 'Full Body A',
  kind: 'core',
  slots: [
    t('main', 'squat', 4),
    t('secondary', 'horizontal-push', 3),
    t('accessory', 'vertical-pull', 3),
    t('accessory', 'hinge', 3),
    t('isolation', 'lateral-delt', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};

const UPPER_1: DayTemplate = {
  title: 'Upper A',
  kind: 'core',
  slots: [
    t('main', 'horizontal-push', 4),
    t('secondary', 'horizontal-pull', 3),
    t('accessory', 'vertical-push', 3),
    t('isolation', 'elbow-extension', 3),
    t('isolation', 'elbow-flexion', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};
const LOWER_1: DayTemplate = {
  title: 'Lower A',
  kind: 'core',
  slots: [
    t('main', 'squat', 4),
    t('secondary', 'hinge', 3),
    t('accessory', 'knee-flexion', 3),
    t('isolation', 'knee-extension', 3),
    t('isolation', 'calf-raise', 3),
    ...core('core-anti-rotation', 'core-lateral'),
  ],
};
const UPPER_2: DayTemplate = {
  title: 'Upper B',
  kind: 'core',
  slots: [
    t('main', 'vertical-pull', 4),
    t('secondary', 'horizontal-push', 3),
    t('isolation', 'lateral-delt', 3),
    t('isolation', 'rear-delt', 3),
    t('isolation', 'chest-fly', 3),
    t('isolation', 'elbow-extension', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};
const LOWER_2: DayTemplate = {
  title: 'Lower B',
  kind: 'core',
  slots: [
    t('main', 'hinge', 4),
    t('secondary', 'squat', 3),
    t('accessory', 'single-leg', 3),
    t('accessory', 'knee-flexion', 3),
    t('isolation', 'elbow-flexion', 3),
    ...core('core-anti-rotation', 'core-lateral'),
  ],
};

const PUSH_1: DayTemplate = {
  title: 'Push A',
  kind: 'core',
  slots: [
    t('main', 'horizontal-push', 4),
    t('secondary', 'vertical-push', 3),
    t('isolation', 'chest-fly', 3),
    t('isolation', 'lateral-delt', 3),
    t('isolation', 'elbow-extension', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};
const PULL_1: DayTemplate = {
  title: 'Pull A',
  kind: 'core',
  slots: [t('main', 'vertical-pull', 4), t('secondary', 'horizontal-pull', 3), t('isolation', 'rear-delt', 3), t('isolation', 'elbow-flexion', 3), ...core('core-anti-rotation', 'core-lateral')],
};
const LEGS_1: DayTemplate = {
  title: 'Legs A',
  kind: 'core',
  slots: [
    t('main', 'squat', 4),
    t('secondary', 'hinge', 3),
    t('accessory', 'knee-flexion', 3),
    t('isolation', 'knee-extension', 3),
    t('isolation', 'calf-raise', 3),
    ...core('core-flexion', 'core-anti-extension'),
  ],
};
const PUSH_2: DayTemplate = {
  title: 'Push B',
  kind: 'core',
  slots: [t('main', 'vertical-push', 4), t('secondary', 'horizontal-push', 3), t('isolation', 'lateral-delt', 3), t('isolation', 'elbow-extension', 3), ...core('core-anti-rotation', 'core-lateral')],
};
const PULL_2: DayTemplate = {
  title: 'Pull B',
  kind: 'core',
  slots: [t('main', 'horizontal-pull', 4), t('secondary', 'vertical-pull', 3), t('isolation', 'rear-delt', 3), t('isolation', 'elbow-flexion', 3), ...core('core-flexion', 'core-anti-extension')],
};
const LEGS_2: DayTemplate = {
  title: 'Legs B',
  kind: 'core',
  slots: [
    t('main', 'hinge', 4),
    t('secondary', 'squat', 3),
    t('accessory', 'single-leg', 3),
    t('accessory', 'knee-flexion', 3),
    t('isolation', 'calf-raise', 3),
    ...core('core-anti-rotation', 'core-lateral'),
  ],
};

/** The fifth day of the 5-day split: the week's only legs day, so it carries no letter. */
const LEGS_5: DayTemplate = { ...LEGS_2, title: 'Legs' };

/** Core days for a profile: one per day asked for as a minimum, 1 to 6 (more clamp to 6), so never more than `daysMin`. */
export function coreDayCount(daysMin: number): number {
  return Math.max(1, Math.min(6, daysMin));
}

/** The most training days a week a plan asks for unless the person asked for 7 as a minimum. */
const MAX_TRAINING_DAYS = 6;

/**
 * A range such as 3 to 4 or 5 to 7 gets one optional bonus day on top of the core days, only while the
 * total stays at `MAX_TRAINING_DAYS` (a person asking for 7 as a minimum gets 6 core days and the bonus).
 * Core days never exceed `daysMin`: someone who asked for 6 to 7 gets 6, not 7.
 */
export function hasBonusDay(daysMin: number, daysMax: number): boolean {
  const core = coreDayCount(daysMin);
  return daysMax > core && core + 1 <= (daysMin >= 7 ? 7 : MAX_TRAINING_DAYS);
}

/**
 * The split by days a week: 1 full body; 2 and 3 full body A, B (and C); 4 upper and lower twice;
 * 5 upper, lower, then push, pull and legs; 6 push, pull and legs twice.
 */
export function templateFor(daysMin: number): DayTemplate[] {
  const n = coreDayCount(daysMin);
  const days =
    n === 1
      ? [FULL_BODY_ONLY]
      : n === 2
        ? [FULL_BODY_A, FULL_BODY_B2]
        : n === 3
          ? [FULL_BODY_A, FULL_BODY_B, FULL_BODY_C]
          : n === 4
            ? [UPPER_1, LOWER_1, UPPER_2, LOWER_2]
            : n === 5
              ? [UPPER_1, LOWER_1, PUSH_1, PULL_1, LEGS_5]
              : [PUSH_1, PULL_1, LEGS_1, PUSH_2, PULL_2, LEGS_2];
  return days.map((d) => ({ ...d, slots: d.slots.map((s) => ({ ...s })) }));
}

function bankHasRole(bank: readonly BankEntry[], pattern: string, role: 'secondary' | 'accessory'): boolean {
  return bank.some((e) => e.pattern === pattern && e.roles.includes(role));
}

/**
 * One bonus day: three slots for the three groups furthest below their band midpoint
 * (Abs excluded: every day already ends with core work), plus two core slots.
 * A slot is `accessory` when the bank has accessory entries for its pattern, else `isolation`.
 * Multi-joint patterns come first (the first as a `secondary` lift when the bank has one), single-joint after.
 */
export function buildBonusDay(coreDays: readonly PlanDay[], muscles: Record<string, PatternMuscles>, bands: Record<BandGroup, Band>, bank: readonly BankEntry[]): DayTemplate {
  const groups = groupVolume(weeklyVolume(coreDays, muscles));
  const ranked = BAND_GROUPS.filter((g) => g !== 'Abs')
    .map((group) => {
      const mid = (bands[group].min + bands[group].max) / 2;
      return { group, ratio: mid === 0 ? 1 : groups[group] / mid };
    })
    .sort((a, b) => a.ratio - b.ratio || BAND_GROUPS.indexOf(a.group) - BAND_GROUPS.indexOf(b.group));

  const slots: SlotTemplate[] = [];
  for (const { group } of ranked) {
    if (slots.length === 3) break;
    const candidates = GROUP_MUSCLES[group].flatMap((m) => patternsFor(m, muscles));
    const pattern = [...candidates].sort((a, b) => PATTERNS.indexOf(a) - PATTERNS.indexOf(b)).pop();
    if (!pattern || slots.some((s) => s.pattern === pattern)) continue;
    slots.push(t(bankHasRole(bank, pattern, 'accessory') ? 'accessory' : 'isolation', pattern, 3));
  }
  const ROLE_RANK: Record<string, number> = { secondary: 0, accessory: 1, isolation: 2 };
  slots.sort((a, b) => Number(ISOLATION_PATTERNS.includes(a.pattern)) - Number(ISOLATION_PATTERNS.includes(b.pattern)) || (ROLE_RANK[a.role] ?? 3) - (ROLE_RANK[b.role] ?? 3));
  const lead = slots[0];
  if (lead && !ISOLATION_PATTERNS.includes(lead.pattern) && bankHasRole(bank, lead.pattern, 'secondary')) lead.role = 'secondary';
  return {
    title: 'Bonus',
    kind: 'bonus',
    slots: [...slots, ...core('core-anti-rotation', 'core-lateral')],
  };
}

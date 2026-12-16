import { ADHERENCE_FLOOR, HIGH_EFFORT, LOW_EFFORT, RETURNING_GAP_DAYS, SKIP_RATE_LIMIT } from '../config.ts';
import { type CoachWords, coachWords } from '../i18n/index.ts';
import type { AdaptResult, AppliedAdjustments, BankEntry, Facts, Skeleton } from '../types.ts';

const EXTRA_ACCESSORY_SETS = 2;

/**
 * Turn what happened last block into adjustments, without asking the model. Missing data
 * (null adherence, no efforts, no session times) means no adjustment from that source.
 * Boundaries: adherence exactly 0.7 keeps the bonus day; efforts of exactly 4.3 count as
 * high; an average of exactly 2.5 counts as low; a skip rate of exactly 0.3 keeps the
 * exercise. `returning` (adherence under the floor and the last workout `RETURNING_GAP_DAYS` or more days ago)
 * builds the block at `RETURNING_SETS_SCALE` of the sets (the skeleton does that). Extra accessory sets are withheld when an early deload or a shorter session is
 * being asked for.
 */
export function adapt(facts: Facts): AdaptResult {
  const out: AdaptResult = {
    dropCandidates: Object.entries(facts.skipRates)
      .filter(([, rate]) => rate > SKIP_RATE_LIMIT)
      .map(([id]) => id)
      .sort(),
    forceRotate: [...new Set(facts.stalledExerciseIds)].sort(),
  };

  if (facts.adherence !== null && facts.adherence < ADHERENCE_FLOOR) {
    out.dropBonusDay = true;
    // Few workouts made, and nothing logged for two weeks or more: the person is coming back, not just missing days.
    if (facts.daysSinceLastSession !== undefined && facts.daysSinceLastSession !== null && facts.daysSinceLastSession >= RETURNING_GAP_DAYS) out.returning = true;
  }

  const lastTwo = facts.recentEfforts.slice(-2);
  if (lastTwo.length === 2 && lastTwo.every((e) => e >= HIGH_EFFORT)) out.earlyDeload = true;

  const tooLong = facts.avgSessionMinutes !== null && facts.avgSessionMinutes > facts.sessionMinutesLimit;
  if (tooLong) out.removeLowestPriorityAccessory = true;

  if (!out.earlyDeload && !tooLong && facts.avgEffort !== null && facts.avgEffort <= LOW_EFFORT) {
    out.extraAccessorySets = EXTRA_ACCESSORY_SETS;
  }
  return out;
}

const nameList = (ids: readonly string[], names: ReadonlyMap<string, string>): string => ids.map((id) => names.get(id) ?? id).join(', ');

/** The "Used your ratings" line names at most this many exercises. */
const MAX_RATING_NAMES = 3;

/**
 * What `adapt` changed, in plain words for the person (stored on the schedule and shown at the
 * start of a block). One entry per adjustment that applied; an empty list when nothing changed.
 * The wording follows what the skeleton really did (`applied`, `deloadWeeks`), not what was asked:
 * a bonus day is only reported dropped when the plan had one, the extra sets are the number
 * actually added in total, and an early deload is reported as the extra lighter week 3. The
 * stalled list is what the candidates really rotated (`CandidateResult.rotatedStalled`: never an
 * anchored main lift, at most `MAX_FORCED_ROTATIONS`), which the caller puts in `forceRotate`. The
 * ratings line ("Used your ratings: ...", at most three names, then "and N more") is there only when `ratings` (`ratingsUsed`,
 * computed by the run from the final plan) names a disliked exercise moved out or a liked one brought in.
 */
export function adaptReasons(
  adjustments: AdaptResult,
  bank: readonly BankEntry[],
  applied: AppliedAdjustments,
  deloadWeeks: readonly number[],
  words: CoachWords = coachWords('en'),
): { code: string; text: string }[] {
  const names = new Map(bank.map((e) => [e.id, e.name]));
  const out: { code: string; text: string }[] = [];
  if (adjustments.dropBonusDay && applied.bonusDayDropped) out.push({ code: 'drop_bonus_day', text: words.dropBonusDay });
  // The early deload lightens the week before the block's last one (week 3 of 4).
  const [earlyWeek, lastWeek] = deloadWeeks.slice(-2);
  if (adjustments.earlyDeload && earlyWeek !== undefined && lastWeek !== undefined) out.push({ code: 'early_deload', text: words.earlyDeload(earlyWeek, lastWeek) });
  if (adjustments.removeLowestPriorityAccessory) out.push({ code: 'shorter_sessions', text: words.shorterSessions });
  if (adjustments.extraAccessorySets && applied.extraSets > 0) out.push({ code: 'extra_sets', text: words.extraSets(applied.extraSets) });
  // Only exercises the bank knows are named: a stale key in the history never reaches the person.
  const excluded = (adjustments.excluded ?? []).filter((id) => names.has(id));
  if (excluded.length > 0) out.push({ code: 'excluded_exercises', text: words.excluded(nameList(excluded, names)) });
  const dropped = adjustments.dropCandidates.filter((id) => names.has(id) && !excluded.includes(id));
  if (dropped.length > 0) out.push({ code: 'skipped_exercises', text: words.skipped(nameList(dropped, names)) });
  const rotated = adjustments.forceRotate.filter((id) => names.has(id));
  if (rotated.length > 0) out.push({ code: 'rotated_exercises', text: words.rotated(nameList(rotated, names)) });
  // At most MAX_RATING_NAMES names in all: the exercises moved out first, then the ones brought in; each part says how many it left out.
  const allOut = (adjustments.ratings?.replaced ?? []).filter((id) => names.has(id));
  const allIn = (adjustments.ratings?.added ?? []).filter((id) => names.has(id) && !allOut.includes(id));
  const movedOut = allOut.slice(0, MAX_RATING_NAMES);
  const broughtIn = allIn.slice(0, MAX_RATING_NAMES - movedOut.length);
  const part = (say: (names: string, more: number) => string, shown: readonly string[], all: readonly string[]): string[] => {
    const more = all.length - shown.length;
    if (shown.length === 0) return more > 0 ? [say('', more)] : [];
    return [say(nameList(shown, names), more)];
  };
  if (allOut.length + allIn.length > 0) {
    const parts = [...part(words.swappedOut, movedOut, allOut), ...part(words.broughtIn, broughtIn, allIn)];
    out.push({ code: 'ratings_used', text: words.ratingsUsed(parts) });
  }
  return out;
}

/** The movement patterns of each equipment gap, in order: the first gap that applies gives the suggestion (its words: `gaps` of coach/i18n/). */
const EQUIPMENT_GAPS: { patterns: readonly string[]; gap: keyof CoachWords['gaps'] }[] = [
  { patterns: ['horizontal-pull', 'vertical-pull'], gap: 'pull' },
  { patterns: ['rear-delt'], gap: 'rearDelt' },
  { patterns: ['elbow-flexion'], gap: 'biceps' },
  { patterns: ['knee-flexion', 'hinge', 'single-leg'], gap: 'hamstring' },
  { patterns: ['horizontal-push', 'vertical-push', 'chest-fly'], gap: 'press' },
  { patterns: ['squat', 'knee-extension'], gap: 'leg' },
];

/**
 * What the finished block tells the person that is not an adjustment of `adapt`, written from the skeleton as it was
 * saved: a lighter start for someone back from a break (only when the sets were really scaled), a gap in their
 * equipment (slots that were dropped because nothing fits), workouts that still run over their workout length after
 * trimming, and what the last week asks (from `week_plan`). One entry each, an empty list when none applies.
 */
export function blockReasons(skeleton: Skeleton, words: CoachWords = coachWords('en')): { code: string; text: string }[] {
  const out: { code: string; text: string }[] = [];
  const scale = skeleton.applied.setsScale;
  if (scale !== undefined && scale < 1) out.push({ code: 'returning_lighter', text: words.returningLighter(Math.round(scale * 10)) });
  const dropped = new Set(skeleton.warnings.filter((w) => w.code === 'unreachable' && w.pattern !== undefined).map((w) => w.pattern as string));
  const gaps = EQUIPMENT_GAPS.filter((g) => g.patterns.some((p) => dropped.has(p)));
  const named = new Set(gaps.flatMap((g) => g.patterns));
  const other = [...dropped].filter((p) => !named.has(p));
  if (gaps.length > 0 || other.length > 0) {
    const nouns = [...gaps.map((g) => words.gaps[g.gap].noun), ...other.map(words.patternGap)];
    const first = gaps[0];
    const suggestion = first ? words.gaps[first.gap].suggestion : words.defaultSuggestion;
    out.push({ code: 'equipment_gap', text: words.equipmentGap(nouns, suggestion) });
  }
  if (skeleton.warnings.some((w) => w.code === 'time_trim')) out.push({ code: 'shorter_sessions_limit', text: words.shorterSessionsLimit });
  const lighter = skeleton.weeks.filter((w) => w.kind === 'deload');
  const last = lighter[lighter.length - 1];
  // The app lists the week's sets already scaled (`frontend/src/utils/weekPlan.ts`), so the line says what to expect, not a ratio to apply.
  if (last)
    out.push({
      code: 'deload_week',
      text: words.deloadWeek(
        lighter.map((w) => w.week),
        last.loadMultiplier < 1,
      ),
    });
  return out;
}

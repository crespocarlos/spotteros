import { ADHERENCE_FLOOR, HIGH_EFFORT, LOW_EFFORT, RETURNING_GAP_DAYS, SKIP_RATE_LIMIT } from '../config.ts';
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
export function adaptReasons(adjustments: AdaptResult, bank: readonly BankEntry[], applied: AppliedAdjustments, deloadWeeks: readonly number[]): { code: string; text: string }[] {
  const names = new Map(bank.map((e) => [e.id, e.name]));
  const out: { code: string; text: string }[] = [];
  if (adjustments.dropBonusDay && applied.bonusDayDropped)
    out.push({ code: 'drop_bonus_day', text: 'You made fewer than 7 in 10 of the planned workouts last block, so this block has one training day less.' });
  // The early deload lightens the week before the block's last one (week 3 of 4).
  const [earlyWeek, lastWeek] = deloadWeeks.slice(-2);
  if (adjustments.earlyDeload && earlyWeek !== undefined && lastWeek !== undefined)
    out.push({ code: 'early_deload', text: `Your last two workouts felt very hard, so this block has a lighter week ${earlyWeek} as well as week ${lastWeek}.` });
  if (adjustments.removeLowestPriorityAccessory)
    out.push({ code: 'shorter_sessions', text: 'Your workouts ran longer than your workout length setting, so one accessory exercise was removed from each day.' });
  if (adjustments.extraAccessorySets && applied.extraSets > 0)
    out.push({
      code: 'extra_sets',
      text: `Your workouts felt easy, so there ${applied.extraSets === 1 ? 'is 1 more set' : `are ${applied.extraSets} more sets`} in total across your accessory exercises.`,
    });
  // Only exercises the bank knows are named: a stale key in the history never reaches the person.
  const excluded = (adjustments.excluded ?? []).filter((id) => names.has(id));
  if (excluded.length > 0) out.push({ code: 'excluded_exercises', text: `Left out because you asked: ${nameList(excluded, names)}.` });
  const dropped = adjustments.dropCandidates.filter((id) => names.has(id) && !excluded.includes(id));
  if (dropped.length > 0) out.push({ code: 'skipped_exercises', text: `You skipped these often, so they were replaced where possible: ${nameList(dropped, names)}.` });
  const rotated = adjustments.forceRotate.filter((id) => names.has(id));
  if (rotated.length > 0)
    out.push({ code: 'rotated_exercises', text: `Your best set has not improved over your recent build weeks on these, so they were swapped for variations: ${nameList(rotated, names)}.` });
  // At most MAX_RATING_NAMES names in all: the exercises moved out first, then the ones brought in; each part says how many it left out.
  const allOut = (adjustments.ratings?.replaced ?? []).filter((id) => names.has(id));
  const allIn = (adjustments.ratings?.added ?? []).filter((id) => names.has(id) && !allOut.includes(id));
  const movedOut = allOut.slice(0, MAX_RATING_NAMES);
  const broughtIn = allIn.slice(0, MAX_RATING_NAMES - movedOut.length);
  const part = (verb: string, shown: readonly string[], all: readonly string[]): string[] => {
    const more = all.length - shown.length;
    if (shown.length === 0) return more > 0 ? [`${verb} ${more} other${more === 1 ? '' : 's'}`] : [];
    return [`${verb} ${nameList(shown, names)}${more > 0 ? ` and ${more} more` : ''}`];
  };
  if (allOut.length + allIn.length > 0) {
    const parts = [...part('swapped out', movedOut, allOut), ...part('brought in', broughtIn, allIn)];
    out.push({ code: 'ratings_used', text: `Used your ratings: ${parts.join('; ')}.` });
  }
  return out;
}

/** What a missing movement pattern costs the person, and one thing that would fix it (first match in this order is the suggestion). */
const EQUIPMENT_GAPS: { patterns: readonly string[]; noun: string; suggestion: string }[] = [
  { patterns: ['horizontal-pull', 'vertical-pull'], noun: 'pulling exercise', suggestion: 'add a pull-up bar or a towel row' },
  { patterns: ['rear-delt'], noun: 'rear shoulder exercise', suggestion: 'add a resistance band or a pair of light dumbbells' },
  { patterns: ['elbow-flexion'], noun: 'biceps exercise', suggestion: 'add a resistance band or a pair of dumbbells' },
  { patterns: ['knee-flexion', 'hinge', 'single-leg'], noun: 'hamstring exercise', suggestion: 'add a resistance band or a pair of dumbbells' },
  { patterns: ['horizontal-push', 'vertical-push', 'chest-fly'], noun: 'pressing exercise', suggestion: 'add a pair of dumbbells or a resistance band' },
  { patterns: ['squat', 'knee-extension'], noun: 'leg exercise', suggestion: 'add a pair of dumbbells or a resistance band' },
];

const joinWords = (words: readonly string[]): string => (words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`);

/**
 * What the finished block tells the person that is not an adjustment of `adapt`, written from the skeleton as it was
 * saved: a lighter start for someone back from a break (only when the sets were really scaled), a gap in their
 * equipment (slots that were dropped because nothing fits), workouts that still run over their workout length after
 * trimming, and what the last week asks (from `week_plan`). One entry each, an empty list when none applies.
 */
export function blockReasons(skeleton: Skeleton): { code: string; text: string }[] {
  const out: { code: string; text: string }[] = [];
  const scale = skeleton.applied.setsScale;
  if (scale !== undefined && scale < 1) {
    out.push({
      code: 'returning_lighter',
      text: `You have been away, so week 1 is lighter: the sets listed are about ${Math.round(scale * 10)} in 10 of a full week, so add a set where it feels easy from week 2.`,
    });
  }
  const dropped = new Set(skeleton.warnings.filter((w) => w.code === 'unreachable' && w.pattern !== undefined).map((w) => w.pattern as string));
  const gaps = EQUIPMENT_GAPS.filter((g) => g.patterns.some((p) => dropped.has(p)));
  const named = new Set(gaps.flatMap((g) => g.patterns));
  const other = [...dropped].filter((p) => !named.has(p));
  if (gaps.length > 0 || other.length > 0) {
    const nouns = [...gaps.map((g) => g.noun), ...other.map((p) => `${p.replace(/-/g, ' ')} exercise`)];
    const suggestion = gaps[0]?.suggestion ?? 'add a pair of dumbbells or a resistance band';
    out.push({ code: 'equipment_gap', text: `Your equipment has no ${joinWords(nouns)}: ${suggestion}.` });
  }
  if (skeleton.warnings.some((w) => w.code === 'time_trim')) {
    out.push({ code: 'shorter_sessions_limit', text: 'Some workouts run longer than your workout length setting; trim sets if you are short on time.' });
  }
  const lighter = skeleton.weeks.filter((w) => w.kind === 'deload');
  const last = lighter[lighter.length - 1];
  if (last) {
    const weeks = lighter.map((w) => w.week);
    // The app lists the week's sets already scaled (`frontend/src/utils/weekPlan.ts`), so the line says what to expect, not a ratio to apply.
    const subject = weeks.length === 1 ? `Week ${weeks[0]} lists` : `Weeks ${weeks.slice(0, -1).join(', ')} and ${last.week} list`;
    out.push({
      code: 'deload_week',
      text: `${subject} fewer sets${last.loadMultiplier < 1 ? '; use a little less weight' : ''}.`,
    });
  }
  return out;
}

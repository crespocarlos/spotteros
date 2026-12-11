// The suggested weight of a weight-and-reps exercise: double progression from last time's sets, computed
// in code like the rest of the planner (the coach and its prompt are not involved). The working weight is
// the heaviest weight logged last time; the sets at it are the working sets (lighter ones are warm-ups or
// back-off sets and do not count). Each suggestion carries the reps it aims for, which the controls start at.
//   a deload week                                         the working weight x the week's load multiplier,
//                                                         rounded down to a plate mark; the top of the range
//   first time after the previous block's lighter weeks   back to the heaviest weight of the workouts before
//                                                         them, when that is heavier; the top of the range
//   every working set reached the top of the rep range   the next weight up (+2.5 kg, or the next 5 lb mark);
//                                                         the bottom of the range
//   any working set fell below the bottom of the range    the same weight; the bottom of the range
//   otherwise                                             the same weight; the top of the range
// A miss never lowers the weight: `last_sets` returns one workout per exercise, so two misses in a row
// cannot be seen here, and the coach already rotates a stalled exercise (`stalledExercises`).
// The app cannot read an earlier block's week plan, so "after the lighter weeks" is a rule of thumb: last
// time fell in the two weeks before this block began (where a block's deload weeks end) and was lighter
// than the workouts before it. An unknown day of last time ('') never skips a cut and never restores.
// No history, no rep target, or another logging kind: no suggestion, and the controls start as before.
import { shiftDay } from '../stats/weeks.ts'
import type { Exercise, SetRow } from '../types.ts'
import { parsePrescription } from './prescription.ts'
import { effectiveKind, weightStepper } from './setEntries.ts'
import { displayWeight, floorToPlate, formatWeight, kgFrom, type WeightUnit } from './units.ts'

/** The lighter weeks running now (`currentDeload` in `weekPlan.ts`). */
export interface Deload {
  /** The week's `load_multiplier`; 1 for a block without a week plan. */
  multiplier: number
  /** The first local day of the lighter weeks: a workout from then on was already lighter. */
  since: string
}

/** What the block says about load on the workout's day. */
export interface LoadContext {
  /** The block's first day (`from_date`). */
  blockFrom: string
  deload: Deload | null
}

export interface LoadSuggestion {
  /** Kilograms, as stored. */
  weightKg: number
  /** The reps to aim for: the controls start at them, and the reason names them when it names any. */
  reps: number
  /** One short line: "Same weight: aim for 8 reps". */
  reason: string
}

export interface SuggestLoadInput extends LoadContext {
  exercise: Exercise
  /** Last time's sets of this exercise (its own key, so a swapped slot reads the swapped exercise's). */
  last: readonly SetRow[] | undefined
  /** The local day of that workout; '' when unknown. */
  lastDay: string
  /** Earlier sets of this exercise (`loadRecentSets`), read only when `afterDeload` holds. */
  earlier?: readonly SetRow[] | undefined
  unit: WeightUnit
}

/** Days before a block's first day that the previous block's lighter weeks can fall in (an early deload makes two weeks). */
const DELOAD_WINDOW_DAYS = 14
/** Workouts before last time that the restore looks back over. */
const RESTORE_LOOKBACK = 3

/** Last time fell in the two weeks before this block began: the previous block's lighter weeks, by default. */
export const afterDeload = (lastDay: string, blockFrom: string): boolean =>
  lastDay !== '' && lastDay < blockFrom && lastDay >= shiftDay(blockFrom, -DELOAD_WINDOW_DAYS)

/** The heaviest weight in the (up to 3) workouts of one exercise before `lastSessionId`; 0 with none. */
const heaviestBefore = (rows: readonly SetRow[], lastSessionId: number): number => {
  const before = rows.filter((r) => r.session_id < lastSessionId)
  const sessions = [...new Set(before.map((r) => r.session_id))]
    .sort((a, b) => b - a)
    .slice(0, RESTORE_LOOKBACK)
  return Math.max(
    0,
    ...before.filter((r) => sessions.includes(r.session_id)).map((r) => r.weight_kg),
  )
}

const deloadReason = (multiplier: number): string =>
  multiplier < 1 ? `Deload: ${Math.round(multiplier * 100)}%` : 'Deload: same weight'

const deloaded = (workingKg: number, shown: number, unit: WeightUnit, deload: Deload): number => {
  if (deload.multiplier >= 1) return workingKg
  const lighter = floorToPlate(shown * deload.multiplier, unit)
  return lighter > 0 ? kgFrom(lighter, unit) : workingKg
}

/** Today's weight for the exercise, the reps to aim for, and why; null when there is nothing to go on. */
export const suggestLoad = ({
  exercise,
  last,
  lastDay,
  earlier,
  unit,
  blockFrom,
  deload,
}: SuggestLoadInput): LoadSuggestion | null => {
  if (!last || last.length === 0 || effectiveKind(exercise, last) !== 'weight_reps') return null
  const p = parsePrescription(exercise.prescription)
  const min = exercise.rep_min ?? p?.repsMin ?? p?.reps
  const max = exercise.rep_max ?? p?.repsMax ?? p?.reps
  if (min === undefined || max === undefined) return null
  const workingKg = Math.max(...last.map((s) => s.weight_kg))
  if (workingKg <= 0) return null
  const reps = last.filter((s) => s.weight_kg === workingKg).map((s) => s.reps ?? 0)
  const shown = displayWeight(workingKg, unit)

  if (deload) {
    // A workout already in these lighter weeks was lighter: keep its weight, never cut it twice.
    const already = lastDay !== '' && lastDay >= deload.since
    const weightKg = already ? workingKg : deloaded(workingKg, shown, unit, deload)
    return { weightKg, reps: max, reason: deloadReason(deload.multiplier) }
  }
  if (earlier && afterDeload(lastDay, blockFrom)) {
    const before = heaviestBefore(earlier, last[0]?.session_id ?? 0)
    if (before > workingKg) {
      return {
        weightKg: before,
        reps: max,
        reason: `Back to ${formatWeight(before, unit)} after the deload`,
      }
    }
  }
  if (reps.every((r) => r >= max)) {
    const next = weightStepper(unit).step(shown, 1)
    const added = Math.round((next - shown) * 10) / 10
    return {
      weightKg: kgFrom(next, unit),
      reps: min,
      reason: `+${added} ${unit}: you hit ${max} reps on every set, now aim for ${min}`,
    }
  }
  const aim = reps.some((r) => r < min) ? min : max
  return { weightKg: workingKg, reps: aim, reason: `Same weight: aim for ${aim} reps` }
}

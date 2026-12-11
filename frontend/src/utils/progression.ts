// The suggested weight of a weight-and-reps exercise: double progression from last time's sets, computed
// in code like the rest of the planner (the coach and its prompt are not involved). The working weight is
// the heaviest weight logged last time; the sets at it are the working sets (lighter ones are warm-ups or
// back-off sets and do not count).
//   every working set reached the top of the rep range   the next weight up: +2.5 kg, or the next 5 lb mark
//   any working set fell below the bottom of the range    the same weight, aiming for the bottom
//   otherwise                                             the same weight, aiming for the top
//   a deload week                                         the working weight x the week's load multiplier,
//                                                         rounded down to a plate mark
// A miss never lowers the weight: `last_sets` returns one workout per exercise, so two misses in a row
// cannot be seen here, and the coach already rotates a stalled exercise (`stalledExercises`).
// No history, no rep target, or another logging kind: no suggestion, and the controls start as before.
import type { Exercise, SetRow } from '../types.ts'
import { parsePrescription } from './prescription.ts'
import { effectiveKind, weightStepper } from './setEntries.ts'
import { displayWeight, floorToPlate, kgFrom, type WeightUnit } from './units.ts'

/** The lighter weeks running now (`currentDeload` in `weekPlan.ts`). */
export interface Deload {
  /** The week's `load_multiplier`; 1 for a block without a week plan. */
  multiplier: number
  /** The first local day of the lighter weeks: a workout from then on was already lighter. */
  since: string
}

export interface LoadSuggestion {
  /** Kilograms, as stored. */
  weightKg: number
  /** One short line: "+2.5 kg: you hit 8 reps on every set last time". */
  reason: string
}

export interface SuggestLoadInput {
  exercise: Exercise
  /** Last time's sets of this exercise (its own key, so a swapped slot reads the swapped exercise's). */
  last: readonly SetRow[] | undefined
  /** The local day of that workout. */
  lastDay: string
  unit: WeightUnit
  deload: Deload | null
}

const deloadReason = (multiplier: number): string =>
  multiplier < 1 ? `Deload: ${Math.round(multiplier * 100)}%` : 'Deload: same weight'

const deloaded = (workingKg: number, shown: number, unit: WeightUnit, deload: Deload): number => {
  if (deload.multiplier >= 1) return workingKg
  const lighter = floorToPlate(shown * deload.multiplier, unit)
  return lighter > 0 ? kgFrom(lighter, unit) : workingKg
}

/** Today's weight for the exercise, and why; null when there is nothing to go on. */
export const suggestLoad = ({
  exercise,
  last,
  lastDay,
  unit,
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
    const weightKg = lastDay >= deload.since ? workingKg : deloaded(workingKg, shown, unit, deload)
    return { weightKg, reason: deloadReason(deload.multiplier) }
  }
  if (reps.every((r) => r >= max)) {
    const next = weightStepper(unit).step(shown, 1)
    const added = Math.round((next - shown) * 10) / 10
    return {
      weightKg: kgFrom(next, unit),
      reason: `+${added} ${unit}: you hit ${max} reps on every set last time`,
    }
  }
  const aim = reps.some((r) => r < min) ? min : max
  return { weightKg: workingKg, reason: `Same weight: aim for ${aim} reps` }
}

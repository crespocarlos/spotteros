// The week of a block and what it asks, applied on read like a swap (`applySwaps.ts`): the saved
// schedule keeps the week-1 prescription the coach wrote, and the week's `sets_multiplier` scales the
// sets shown. The week's `load_multiplier` reaches the suggested weight (`progression.ts`) through
// `currentDeload`; the deload line on Today and Plan says the week is lighter.
import { blockWeekCount } from '../../../lib/schedule/weeks.ts'
import { shiftDay } from '../stats/weeks.ts'
import type { Exercise, Schedule } from '../types.ts'
import { blockProgress } from './dates.ts'
import { parsePrescription } from './prescription.ts'
import type { Deload } from './progression.ts'

export interface BlockWeek {
  /** 1-based week of the block today falls in. */
  week: number
  weeks: number
  deload: boolean
  /** 1 when the block has no week plan, or the plan has no entry for this week. */
  setsMultiplier: number
}

/** Keeps 0.6 x 5 = 3 from rounding up to 4 through floating point, as the coach does. */
const EPSILON = 1e-9
const LEADING_SETS = /^(\s*)\d{1,2}/

/** Sets of a scaled week: rounded up, at least 1. The coach's `deloadSets` (`coach/plan/phase.ts`) for any multiplier. */
export const scaleSets = (sets: number, multiplier: number): number =>
  Math.max(1, Math.ceil(sets * multiplier - EPSILON))

/**
 * The 1-based weeks that are lighter: the week plan's deload weeks, else `deload_weeks`, else the last
 * week (what every block before them was).
 */
export const deloadWeeks = (schedule: Schedule, weeks: number): number[] =>
  schedule.week_plan?.filter((w) => w.kind === 'deload').map((w) => w.week) ??
  schedule.deload_weeks ?? [weeks]

/** Where `today` falls in the block and what that week asks; null when the block is not running. */
export const blockWeek = (schedule: Schedule, today: string): BlockWeek | null => {
  const p = blockProgress(schedule.from_date, schedule.to_date, today)
  if (p.state !== 'active') return null
  const weeks = blockWeekCount(p.totalDays)
  const entry = schedule.week_plan?.find((w) => w.week === p.week)
  return {
    week: p.week,
    weeks,
    deload: deloadWeeks(schedule, weeks).includes(p.week),
    setsMultiplier: entry?.sets_multiplier ?? 1,
  }
}

/**
 * The lighter weeks running on `today`: the week's load multiplier (1 when the block has no week plan)
 * and the first day of the run of deload weeks it belongs to (an early deload makes two in a row);
 * null in a build week or outside the block.
 */
export const currentDeload = (schedule: Schedule, today: string): Deload | null => {
  const week = blockWeek(schedule, today)
  if (!week?.deload) return null
  const lighter = deloadWeeks(schedule, week.weeks)
  let first = week.week
  while (lighter.includes(first - 1)) first -= 1
  const entry = schedule.week_plan?.find((w) => w.week === week.week)
  return {
    multiplier: entry?.load_multiplier ?? 1,
    since: shiftDay(schedule.from_date, 7 * (first - 1)),
  }
}

/**
 * The exercise (and each of its swap options) with its sets passed through `change`: `sets` and the
 * leading number of the prescription. An exercise whose sets are unknown keeps them.
 */
const mapSets = (exercise: Exercise, change: (sets: number) => number): Exercise => {
  const parsed = parsePrescription(exercise.prescription)
  const base = exercise.sets ?? parsed?.sets
  const out: Exercise = { ...exercise }
  if (exercise.swapOptions) out.swapOptions = exercise.swapOptions.map((o) => mapSets(o, change))
  if (base === undefined) return out
  const sets = change(base)
  out.sets = sets
  if (parsed) out.prescription = exercise.prescription.replace(LEADING_SETS, `$1${sets}`)
  return out
}

const scaleExercise = (exercise: Exercise, multiplier: number): Exercise =>
  mapSets(exercise, (sets) => scaleSets(sets, multiplier))

/** The schedule with every exercise's (and swap option's) sets scaled; the same object at a multiplier of 1. */
export const applySetsMultiplier = (schedule: Schedule, multiplier: number): Schedule => {
  if (multiplier === 1) return schedule
  return {
    ...schedule,
    days: schedule.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((e) => scaleExercise(e, multiplier)),
    })),
  }
}

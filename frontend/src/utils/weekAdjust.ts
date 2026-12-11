// The volume of this week of a block, adjusted from how the week before went, applied on read like a
// swap (`applySwaps.ts`) and the week's multiplier (`weekPlan.ts`): the saved schedule is never edited.
// Deterministic and local: it reads only the sessions already loaded, so it needs no request and no
// database change. The coach still adapts the next block from the whole history.
import { exercisesDoneCount } from '../stats/exercisesDone.ts'
import type { Schedule, SessionRow } from '../types.ts'
import { blockProgress, localDate } from './dates.ts'
import { type BlockWeek, mapSets } from './weekPlan.ts'

/** `fewer`: last week felt hard; `unfinished`: it was left undone; both take one set off. */
const WEEK_ADJUSTMENTS = ['none', 'fewer', 'unfinished', 'more'] as const
export type WeekAdjustment = (typeof WEEK_ADJUSTMENTS)[number]

/** A stored value (the `::active` record) that is one of the adjustments. */
export const isWeekAdjustment = (value: unknown): value is WeekAdjustment =>
  WEEK_ADJUSTMENTS.some((a) => a === value)

export interface WeekAdjustmentInput {
  /** The block as saved (or with its swaps): only its dates, title and the exercises of each day are read. */
  schedule: Schedule
  sessions: readonly SessionRow[]
  /** The week the sets are shown for (`blockWeek`); null outside the block. */
  week: BlockWeek | null
}

/**
 * The thresholds, in one place. Easy is the coach's own line (`effort.low` in `data/coach-bands.json`,
 * 2.5: Easy and Light on the effort prompt), written as the whole rating it allows so the entry does not
 * carry the bands file; `weekAdjust.test.ts` fails if the two drift apart. Hard is the prompt's "Hard"
 * and "Max": the coach's `effort.high` (4.3) is a level for an average of ratings and would count only
 * Max for a single workout.
 */
const WEEK_ADJUST = {
  /** Fewer logged workouts than this last week: no change. */
  minSessions: 2,
  /** A workout rated at or above this felt hard. */
  hardEffort: 4,
  /** A workout rated at or below this felt easy: the highest whole rating at or below `effort.low`. */
  easyEffort: 2,
  /** Below this share of the planned exercises completed last week: one set fewer. */
  completionFloor: 0.7,
  /** Only an exercise with at least this many sets loses one, so none goes below `minSetsToTrim - 1`. */
  minSetsToTrim: 3,
} as const

interface Completion {
  done: number
  planned: number
}

/**
 * Exercises completed in a session against those its workout plans; null when the workout is not in
 * the block, or the session says nothing of what was completed (neither `exercises_done` nor
 * `exercise_end_at`: not the same as nothing completed).
 */
const completion = (session: SessionRow, schedule: Schedule): Completion | null => {
  const day = schedule.days.find((d) => d.title === session.day)
  if (!day || day.exercises.length === 0) return null
  const done = exercisesDoneCount(session)
  if (done === null) return null
  return { done: Math.min(done, day.exercises.length), planned: day.exercises.length }
}

/** The sessions of this block logged in the week before `week`, by the local day each started. */
const lastWeekSessions = (
  schedule: Schedule,
  sessions: readonly SessionRow[],
  week: number,
): SessionRow[] =>
  sessions.filter((s) => {
    if (s.workout !== schedule.title) return false
    const day = localDate(s.started_at ?? s.logged_at)
    const p = blockProgress(schedule.from_date, schedule.to_date, day)
    return p.state === 'active' && p.week === week - 1
  })

/**
 * How this week's sets change from last week. No change in week 1, in a deload week, or with fewer
 * than `minSessions` workouts logged last week. One set fewer when more than half of last week's
 * workouts felt hard, or when under `completionFloor` of their planned exercises were completed
 * (an exercise counts once it is completed or has a confirmed set). One set more when every workout
 * was rated easy and every planned exercise completed. Otherwise no change.
 */
export const weekAdjustment = ({
  schedule,
  sessions,
  week,
}: WeekAdjustmentInput): WeekAdjustment => {
  if (!week || week.week <= 1 || week.deload) return 'none'
  const last = lastWeekSessions(schedule, sessions, week.week)
  if (last.length < WEEK_ADJUST.minSessions) return 'none'
  const hard = last.filter((s) => s.effort !== null && s.effort >= WEEK_ADJUST.hardEffort).length
  if (hard * 2 > last.length) return 'fewer'
  const counts = last.map((s) => completion(s, schedule))
  const known = counts.filter((c): c is Completion => c !== null)
  const done = known.reduce((n, c) => n + c.done, 0)
  const planned = known.reduce((n, c) => n + c.planned, 0)
  if (planned > 0 && done / planned < WEEK_ADJUST.completionFloor) return 'unfinished'
  const allEasy = last.every((s) => s.effort !== null && s.effort <= WEEK_ADJUST.easyEffort)
  const allDone = counts.every((c) => c !== null && c.done === c.planned)
  return allEasy && allDone ? 'more' : 'none'
}

/**
 * The schedule with the adjustment applied: `fewer` and `unfinished` take one set off every exercise
 * with `minSetsToTrim` or more sets; `more` adds one set to the first exercise of each workout. Swap
 * options change with their slot. The same object for `none`.
 */
export const applyWeekAdjustment = (schedule: Schedule, adjustment: WeekAdjustment): Schedule => {
  if (adjustment === 'none') return schedule
  const trim = (sets: number): number => (sets >= WEEK_ADJUST.minSetsToTrim ? sets - 1 : sets)
  return {
    ...schedule,
    days: schedule.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((e, i) => {
        if (adjustment === 'more') return i === 0 ? mapSets(e, (sets) => sets + 1) : e
        return mapSets(e, trim)
      }),
    })),
  }
}

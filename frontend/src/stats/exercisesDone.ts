import type { SessionRow } from '../types.ts'

/**
 * How many exercises a logged workout completed: `exercises_done` (an exercise counts once it is
 * completed or has a confirmed set), else the exercises with an end time in `exercise_end_at` (older
 * workouts). Null when the workout records neither, which is not the same as nothing completed.
 */
export const exercisesDoneCount = (session: SessionRow): number | null => {
  if (session.exercises_done) return session.exercises_done.length
  return session.exercise_end_at ? Object.keys(session.exercise_end_at).length : null
}

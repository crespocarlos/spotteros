import type { Schedule } from '../types.ts'

/**
 * The reasons stored with the block, as the app shows them. With a week plan the app lists the
 * deload week's sets already scaled and says the week is lighter itself, so the coach's
 * `deload_week` line is left out: blocks saved before the app applied the plan word it as a ratio
 * still to apply ("do about 3 of every 5 sets"), which would now cut the sets twice.
 */
export const coachReasons = (schedule: Schedule): NonNullable<Schedule['adaptations']> =>
  (schedule.adaptations ?? []).filter((a) => !(schedule.week_plan && a.code === 'deload_week'))

/** Plan's coach card, line by line: the coach's note, then the reasons. Empty: no card. */
export const coachLines = (schedule: Schedule): string[] => [
  ...(schedule.coach_note ? [schedule.coach_note] : []),
  ...coachReasons(schedule).map((a) => a.text),
]

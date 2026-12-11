// Whether the next block is late. The coach runs once a day and builds the next block the day before
// the current one ends, so a block that ended yesterday or ends today is normal (`due`). From
// `OVERDUE_AFTER_DAYS` days past its last day at least two runs were missed: the coach has stopped
// and the person sees it (`overdue`). Pure: the caller passes today's local date (`localToday`).

import type { Schedule } from '../types.ts'
import { daysBetween } from '../utils/dates.ts'

export type PlanDueState = 'ok' | 'due' | 'overdue'

/** Days after the block's last day (`to_date`) from which the next block counts as late. */
const OVERDUE_AFTER_DAYS = 2

/** `ok` while the block runs, `due` on its last day and the day after, `overdue` from then on. */
export const planOverdue = (schedule: Pick<Schedule, 'to_date'>, today: string): PlanDueState => {
  // A schedule saved without a valid end date (repaired to '') has no deadline to miss.
  if (schedule.to_date === '') return 'ok'
  const late = daysBetween(schedule.to_date, today)
  if (Number.isNaN(late) || late < 0) return 'ok'
  return late < OVERDUE_AFTER_DAYS ? 'due' : 'overdue'
}

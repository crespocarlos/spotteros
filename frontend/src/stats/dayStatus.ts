import * as workout from '../i18n/en/workout.ts'
import { daysBetween, relativeDay } from '../utils/dates.ts'
import { isLongBreak } from './recommendedDay.ts'

export interface DayStatus {
  /** "Last done 3 days ago" or "Not done yet this block". */
  last: string
  /** " · 2 times this block", or empty. */
  rest: string
  /** The last time was 14 days ago or more: only `last` is drawn in the warning colour. */
  warn: boolean
}

/**
 * The one status line of a day: when it was last done and how often in this block, as
 * "Last done 14 days ago · 1 time this block" or "Not done yet this block".
 */
export const dayStatusLine = (input: {
  /** Local date of the last time this day was done, or null. */
  lastDone: string | null
  today: string
  /** Times this day was done in this block. */
  timesThisBlock: number
}): DayStatus => {
  const { lastDone, today, timesThisBlock } = input
  if (lastDone === null) return { last: workout.statusNotDoneYet, rest: '', warn: false }
  const n = timesThisBlock
  return {
    last: workout.statusLastDone(relativeDay(lastDone, today)),
    rest: n > 0 ? workout.statusTimesThisBlock(n) : '',
    warn: isLongBreak(daysBetween(lastDone, today)),
  }
}

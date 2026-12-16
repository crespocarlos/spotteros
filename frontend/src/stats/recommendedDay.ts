// Which day of the block to do next. Pure: the caller passes today's local date.
import { isBonusTitle } from '../../../lib/schedule/bonus.ts'
import { daysBetween, localDate } from '../utils/dates.ts'

interface DayLike {
  title: string
}
interface SessionLike {
  workout: string
  day: string
  logged_at: string
}

export interface Recommendation {
  /** Index in `schedule.days` of the day to do next. */
  index: number
  /** Local date of the most recent session of this block (any day, bonus included), or null. */
  lastDoneDate: string | null
  /** Whole days from that date to today. */
  daysSinceLast: number | null
  /** The last session is `LONG_BREAK_DAYS` days ago or more: the card says how long it has been. */
  longBreak: boolean
  /** No session of this block yet. */
  notDoneInBlock: boolean
}

/** From this many days away the card says how long it has been (the next day stays the same). */
export const LONG_BREAK_DAYS = 14

/** The one rule for "a long time ago": this many days or more (Today's hero and the day status). */
export const isLongBreak = (days: number): boolean => days >= LONG_BREAK_DAYS

/** The coach's optional extra session, titled "Bonus" in its language (`isBonusTitle`, lib/schedule/bonus.ts). */
export const isBonusDay = (day: DayLike): boolean => isBonusTitle(day.title)

/**
 * The rule:
 * - Only sessions of THIS block count (`session.workout` equals the block title and `session.day`
 *   is one of its days); an older block's history says nothing about this block's cycle.
 * - The cycle is the block's days in order, without the bonus day: the next day is the one after
 *   the most recently completed cycle day, wrapping around. A bonus day is not part of the cycle,
 *   so doing it never moves "next up"; if every day were a bonus day they all count.
 * - With no cycle session in this block, the first cycle day is next.
 * - Time does not move the cycle: after a long break the next day is still the next day, and
 *   `longBreak` lets the card say how long it has been.
 */
export const recommendedDay = (
  schedule: { title: string; days: readonly DayLike[] },
  sessions: readonly SessionLike[],
  today: string,
): Recommendation => {
  const { days } = schedule
  const core = days.map((_, i) => i).filter((i) => !isBonusDay(days[i] as DayLike))
  const cycle = core.length > 0 ? core : days.map((_, i) => i)

  let last: { index: number; time: number; iso: string } | null = null
  let lastCycle: { index: number; time: number } | null = null
  for (const s of sessions) {
    if (s.workout !== schedule.title) continue
    const index = days.findIndex((d) => d.title === s.day)
    if (index < 0) continue
    const time = Date.parse(s.logged_at)
    if (Number.isNaN(time)) continue
    // `>=` so that of two sessions at the same instant the later one in the list wins.
    if (!last || time >= last.time) last = { index, time, iso: s.logged_at }
    if (cycle.includes(index) && (!lastCycle || time >= lastCycle.time)) lastCycle = { index, time }
  }

  const first = cycle[0] ?? 0
  const position = lastCycle ? cycle.indexOf(lastCycle.index) : -1
  const index = position < 0 ? first : (cycle[(position + 1) % cycle.length] ?? first)
  if (!last) {
    return {
      index,
      lastDoneDate: null,
      daysSinceLast: null,
      longBreak: false,
      notDoneInBlock: true,
    }
  }
  const lastDoneDate = localDate(last.iso)
  if (lastDoneDate === '') {
    return {
      index,
      lastDoneDate: null,
      daysSinceLast: null,
      longBreak: false,
      notDoneInBlock: true,
    }
  }
  const daysSinceLast = Math.max(0, daysBetween(lastDoneDate, today))
  return {
    index,
    lastDoneDate,
    daysSinceLast,
    longBreak: isLongBreak(daysSinceLast),
    notDoneInBlock: false,
  }
}

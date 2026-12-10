import type { SessionRow, WorkoutLog } from '../types'
import { localToday } from './dates.ts'

const pad = (n: number): string => String(n).padStart(2, '0')

/** `YYYY-MM-DD` of a calendar Date built with `new Date(y, m, d)` (pure calendar arithmetic, no time zone involved). */
export const toDateStr = (d: Date): string =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

/**
 * Today as a calendar Date at midnight whose year, month and day are `localToday()`'s: the day in the
 * zone the server holds for the person, not the device's clock. History and the heatmap count their
 * days from it, so they agree with Today and the streak.
 */
export const todayDate = (): Date => {
  const [y = 1970, m = 1, d = 1] = localToday().split('-').map(Number)
  return new Date(y, m - 1, d)
}

const FULL_MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

export interface DayCell {
  date: number | null
  dateStr: string | null
  attended: boolean
  isToday: boolean
  isFuture: boolean
}

export function buildMonthGrid(
  dateSet: Set<string>,
  year?: number,
  month?: number,
): { label: string; rows: DayCell[][] } {
  const today = todayDate()
  const todayStr = toDateStr(today)
  if (year === undefined) year = today.getFullYear()
  if (month === undefined) month = today.getMonth()
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  const cells: DayCell[] = Array.from({ length: firstDow }, () => ({
    date: null,
    dateStr: null,
    attended: false,
    isToday: false,
    isFuture: false,
  }))

  for (let d = 1; d <= daysInMonth; d++) {
    const dateObj = new Date(year, month, d)
    const dateStr = toDateStr(dateObj)
    cells.push({
      date: d,
      dateStr,
      attended: dateSet.has(dateStr),
      isToday: dateStr === todayStr,
      isFuture: dateObj > today,
    })
  }
  while (cells.length % 7 !== 0) {
    cells.push({
      date: null,
      dateStr: null,
      attended: false,
      isToday: false,
      isFuture: false,
    })
  }
  const rows: DayCell[][] = []
  for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7))
  return { label: `${FULL_MONTH_NAMES[month]} ${year}`, rows }
}

const COMPACT_WEEKS = 26

export function buildCompactGrid(): (string | null)[][] {
  const today = todayDate()
  const todayDow = (today.getDay() + 6) % 7
  const cursor = new Date(today)
  cursor.setDate(today.getDate() - todayDow - (COMPACT_WEEKS - 1) * 7)
  const weeks: (string | null)[][] = []
  for (let w = 0; w < COMPACT_WEEKS; w++) {
    const days: (string | null)[] = []
    for (let d = 0; d < 7; d++) {
      days.push(cursor > today ? null : toDateStr(cursor))
      cursor.setDate(cursor.getDate() + 1)
    }
    weeks.push(days)
  }
  return weeks
}

/**
 * The per-workout, per-day aggregate that the old get-log function computed in SQL: how many times
 * a day was done, the total time, the last time (the greatest ISO string) and the average effort of
 * the sessions that were rated (null when none was).
 */
export function buildLog(sessions: SessionRow[]): WorkoutLog {
  const log: WorkoutLog = {}
  const efforts: Record<string, Record<string, { sum: number; n: number }>> = {}
  for (const s of sessions) {
    const byDay = log[s.workout] ?? {}
    log[s.workout] = byDay
    const stat = byDay[s.day] ?? {
      count: 0,
      total_seconds: 0,
      last_done: s.logged_at,
      avg_effort: null,
    }
    byDay[s.day] = stat
    stat.count += 1
    stat.total_seconds += s.duration_seconds
    if (s.logged_at > (stat.last_done ?? '')) stat.last_done = s.logged_at
    if (s.effort !== null) {
      const byEffortDay = efforts[s.workout] ?? {}
      efforts[s.workout] = byEffortDay
      const e = byEffortDay[s.day] ?? { sum: 0, n: 0 }
      byEffortDay[s.day] = e
      e.sum += s.effort
      e.n += 1
    }
  }
  for (const [workout, byDay] of Object.entries(efforts)) {
    for (const [day, e] of Object.entries(byDay)) {
      const slot = log[workout]?.[day]
      if (slot) slot.avg_effort = e.sum / e.n
    }
  }
  return log
}

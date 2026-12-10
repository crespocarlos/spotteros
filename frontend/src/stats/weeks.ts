// Weeks that met the plan: the one streak definition every screen uses. A week runs Monday to
// Sunday and meets the plan when it has at least `weeklyTarget` workout days. The streak is the
// number of consecutive such weeks ending with the current one, or with last week while the
// current one is still in progress (a week that has not finished cannot break the streak).
import { localDay } from './localDay.ts'
import { isBonusDay } from './recommendedDay.ts'

const DAY_MS = 86_400_000

const dayNumber = (day: string): number => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}

/** The Monday of the week of a `YYYY-MM-DD` date, as a day number (1970-01-01 was a Thursday). */
const weekIndex = (day: string): number => Math.floor((dayNumber(day) + 3) / 7)

const dayString = (n: number): string => new Date(n * DAY_MS).toISOString().slice(0, 10)

/** `day` moved by `n` days (negative: earlier), all as plain `YYYY-MM-DD` dates. */
export const shiftDay = (day: string, n: number): string => dayString(dayNumber(day) + n)

/** The Monday of the week `day` is in: the key of every weekly bucket. */
export const weekStart = (day: string): string => dayString(weekIndex(day) * 7 - 3)

/** Workouts per week the plan asks for: the block's days without the optional bonus day (at least 1). */
export const weeklyTarget = (schedule: { days: readonly { title: string }[] }): number =>
  Math.max(1, schedule.days.filter((d) => !isBonusDay(d)).length)

/** The target of a week before the current block began: we cannot know the old block's days, so a week meets it with 2 workouts (or the block's own target when that is lower). */
const EARLIER_BLOCK_TARGET = 2
/** The streak is counted back at most this many weeks (ten years). */
const MAX_STREAK_WEEKS = 520

/**
 * Consecutive weeks (ending now) in which `days` has at least the target of different workout days.
 * The target is at least 1. Weeks before the week the current block began (`blockStart`) use a fixed
 * target of 2 workouts (never more than `target`), because the days of earlier blocks are not
 * known: a block that changes from 3 to 4 days must not turn every earlier week into a miss.
 */
export const streakWeeks = (
  days: readonly string[],
  target: number,
  today: string,
  blockStart?: string,
): number => {
  const goal = Math.max(1, Math.floor(Number.isFinite(target) ? target : 1))
  const perWeek = new Map<number, Set<string>>()
  for (const day of days) {
    const w = weekIndex(day)
    const set = perWeek.get(w) ?? new Set<string>()
    set.add(day)
    perWeek.set(w, set)
  }
  const blockWeek = blockStart ? weekIndex(blockStart) : null
  const met = (w: number): boolean => {
    const needed = blockWeek !== null && w < blockWeek ? Math.min(goal, EARLIER_BLOCK_TARGET) : goal
    return (perWeek.get(w)?.size ?? 0) >= needed
  }
  const current = weekIndex(today)
  let w = met(current) ? current : current - 1
  let streak = 0
  while (streak < MAX_STREAK_WEEKS && met(w)) {
    streak += 1
    w -= 1
  }
  return streak
}

/** The streak every screen shows: weeks that met the block's weekly target, counted from `today`. */
export const planStreak = (
  sessions: readonly { logged_at: string }[],
  schedule: { days: readonly { title: string }[]; from_date?: string },
  today: string,
): number =>
  streakWeeks(
    sessions.map((s) => localDay(s.logged_at)).filter(Boolean),
    weeklyTarget(schedule),
    today,
    schedule.from_date || undefined,
  )

// Calendar dates as `YYYY-MM-DD` text in the device's LOCAL time zone. Every "today" in the app
// comes from `localToday()`: a session logged at 23:30 is still that evening's workout, and a block
// that ends on the 28th is still running on the evening of the 28th, whatever UTC says.

import { localDay } from '../stats/localDay.ts'

/** The calendar date of an instant (default: now) in the app's zone: the server's stored one, else the device's. */
export const localToday = (now: Date = new Date()): string => localDay(now.toISOString())

/** The local calendar date of a stored timestamp (`sessions.logged_at`, an ISO string); '' when it is not a date. */
export const localDate = (iso: string): string => localDay(iso)

const DAY_MS = 86_400_000

const toDayNumber = (date: string): number => {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number)
  // UTC arithmetic on a plain date has no daylight-saving hour in it.
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}

/** Whole days from `from` to `to` (negative when `to` is earlier). */
export const daysBetween = (from: string, to: string): number => toDayNumber(to) - toDayNumber(from)

/**
 * The weeks a block of `totalDays` days has, from its own dates (mirrors the coach's `storedBlockWeeks`):
 * days over 7, rounded, so 28 to 31 days are 4. Under 2 weeks is not a block (a placeholder row): 4.
 */
export const blockWeekCount = (totalDays: number): number => {
  const weeks = Math.round(totalDays / 7)
  return weeks < 2 ? 4 : weeks
}

export interface BlockProgress {
  /** 1-based day of the block; 0 before it starts, `totalDays` + 1 or more after it ends. */
  dayNumber: number
  totalDays: number
  /** Days after today up to and including the last day; 0 on the last day and after it. */
  daysLeft: number
  /** 1 to the block's weeks (`blockWeekCount`), clamped. */
  week: number
  state: 'upcoming' | 'active' | 'ended'
}

/** Where `today` falls in a block running from `fromDate` to `toDate` (both inclusive). */
export const blockProgress = (fromDate: string, toDate: string, today: string): BlockProgress => {
  const totalDays = daysBetween(fromDate, toDate) + 1
  const dayNumber = daysBetween(fromDate, today) + 1
  const state = dayNumber < 1 ? 'upcoming' : dayNumber > totalDays ? 'ended' : 'active'
  const week = Math.min(blockWeekCount(totalDays), Math.max(1, Math.ceil(dayNumber / 7)))
  return { dayNumber, totalDays, daysLeft: Math.max(0, totalDays - dayNumber), week, state }
}

/**
 * A past local date in plain words: "today", "yesterday", "3 days ago", "2 weeks ago" (from 14
 * days), "3 months ago" (from 10 weeks); "never" when there is no date. A date in the future (a
 * clock set back) reads as "today".
 */
export const relativeDay = (from: string | null, today: string): string => {
  if (from === null) return 'never'
  const days = daysBetween(from, today)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days < 14) return `${days} days ago`
  if (days < 70) return `${Math.floor(days / 7)} weeks ago`
  return `${Math.floor(days / 30)} months ago`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-06-01" as "Jun 1". */
export const formatDate = (iso: string): string => {
  const [, m, d] = iso.split('-').map(Number)
  return `${MONTHS[(m ?? 1) - 1]} ${d}`
}

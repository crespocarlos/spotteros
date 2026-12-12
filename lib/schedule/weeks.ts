// The weeks a stored block spans, read from its own dates: the coach (`coach/history/facts.ts`, `sets.ts`) and the app
// (Today, Plan, Progress) read a block's length here. A stored block keeps the length it was saved with, whatever
// `COACH_BLOCK_WEEKS` (`blockWeeks` in coach/config.ts) says now. No Node import: the app's entry reads it.
import { DAY_MS } from '../util/days.ts';

/** Weeks in a block unless `COACH_BLOCK_WEEKS` says otherwise. */
export const DEFAULT_BLOCK_WEEKS = 4;
export const MIN_BLOCK_WEEKS = 2;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The weeks a block of `totalDays` days has (both dates counted): days over 7, rounded, so 28 to 31 days are 4.
 * Under `MIN_BLOCK_WEEKS` weeks is not a block (a placeholder row): the default length.
 */
export function blockWeekCount(totalDays: number): number {
  const weeks = Math.round(totalDays / 7);
  return weeks < MIN_BLOCK_WEEKS ? DEFAULT_BLOCK_WEEKS : weeks;
}

/**
 * The weeks a stored block spans (both dates inclusive: 28 days is 4), by `blockWeekCount`. Dates that are not a
 * block (not `YYYY-MM-DD`) give the default length.
 */
export function storedBlockWeeks(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (!DATE.test(from) || !DATE.test(to) || Number.isNaN(a) || Number.isNaN(b)) return DEFAULT_BLOCK_WEEKS;
  return blockWeekCount((b - a) / DAY_MS + 1);
}

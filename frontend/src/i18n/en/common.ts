// Words used on more than one screen, and the calendar and unit words the formatters use. Part of the entry:
// a lazy chunk may import this file at no cost, but its own words live in its own area file (docs/i18n.md).
// One export per message, read as `import * as common from '../i18n/en/common'`: the bundler turns
// `common.disclaimer` into a plain local, so no key name reaches the bundle.
import { brand } from '../../brand.ts'
import type { WeekAdjustment } from '../../utils/weekAdjust.ts'

/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const disclaimer = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`
/** Beside every note the coach wrote. */
export const coachDisclaimer = 'General training guidance, not medical advice.'
/** The marker on an exercise row whose confirmed sets beat every earlier workout (glossary: personal record). */
export const prMark = 'PR'
/** Its accessible name, and the lead of the line in the summary after Done. */
export const newPr = 'New personal record'
/**
 * What the waiting screen says about how long the first block takes. True with and without the optional
 * first-block run (COACH_FIRST_BLOCK_RUN, docs/coach.md "First block"): the build cannot know which is on.
 */
export const holdingUsualWait = 'Your first block usually arrives within a day.'
/** Under the week line on Today and Plan, when this week's sets were adjusted from last week (`utils/weekAdjust.ts`). */
export const weekAdjust: Record<Exclude<WeekAdjustment, 'none'>, string> = {
  fewer: 'This week: one set fewer on exercises with 3 or more sets. Last week felt hard.',
  unfinished:
    'This week: one set fewer on exercises with 3 or more sets. Last week, some exercises were left undone.',
  more: "This week: one more set on each workout's first exercise. Last week felt easy.",
}

/** January first. */
export const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const
export const monthsLong = [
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
] as const
/** Sunday first, as `Date.getUTCDay()` counts. */
export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
/** "Jun 1". */
export const monthDay = (month: string, day: number) => `${month} ${day}`
/** "9 Nov". */
export const dayMonth = (day: number, month: string) => `${day} ${month}`
/** "Thu 26 Nov": `date` is a `dayMonth`. */
export const weekdayDate = (weekday: string, date: string) => `${weekday} ${date}`
/** "June 2026". */
export const monthYear = (month: string, year: number) => `${month} ${year}`

// How long ago a day was (`relativeDay`, utils/dates.ts).
export const never = 'never'
export const today = 'today'
export const yesterday = 'yesterday'
/** 2 to 13 days. */
export const daysAgo = (days: number) => `${days} days ago`
/** 2 to 9 weeks. */
export const weeksAgo = (weeks: number) => `${weeks} weeks ago`
/** 2 months or more. */
export const monthsAgo = (months: number) => `${months} months ago`

/** A weight unit in words, for a screen reader and a chart summary. The symbols (kg, lb) are not translated. */
export const unitNames = { kg: 'kilograms', lb: 'pounds' }

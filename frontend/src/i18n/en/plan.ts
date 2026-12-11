// The Plan tab, the shell around the tabs (`PlanView`) and the Progress tab's frame: part of the entry.
// One export per message: consumers `import * as plan`, so the names minify (docs/i18n.md).
import { plural } from '../format.ts'

const WEEK_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

/** A block's name on screen: the stored `Workout 7` is "Block 7" (utils/blockLabel.ts). */
export const blockLabel = (n: string | number) => `Block ${n}`

// ---------- the week line (Today and Plan) ----------
export const weekOf = (week: number, weeks: number) => `Week ${week} of ${weeks}`
/** The one sentence a deload week carries, on Today and Plan. */
export const deloadLine = 'Deload week: lighter on purpose, so you recover before the next block.'

// ---------- the Plan tab ----------
export const headlineUpcoming = 'Starts soon'
export const headlineDays = (n: number) => `${n} days`
export const headlineEnded = 'This block has ended'
export const headlineLate = 'The next one is late: see Today'
export const headlineOnItsWay = 'A new one is on its way'
export const headlineDay = (day: number, total: number) => `Day ${day} of ${total}`
export const headlineDaysLeft = (n: number) =>
  plural(n, { one: `${n} day left`, other: `${n} days left` })
/** "Jun 1 → Jun 28 · 4 workouts" (the count is not pluralised). */
export const dates = (from: string, to: string, workouts: number) =>
  `${from} → ${to} · ${workouts} workouts`
export const weeksTitle = (weeks: number) =>
  weeks === 1 ? 'The week' : `The ${WEEK_WORDS[weeks] ?? weeks} weeks`
export const week = (n: number) => `Week ${n}`
export const build = 'Build'
export const deload = 'Deload'
/** Which weeks build up and which are lighter. `lighter` is never empty here. */
export const weeksBuild = (first: number) =>
  first <= 1 ? '' : first === 2 ? 'Week 1 builds up.' : `Weeks 1 to ${first - 1} build up.`
export const weeksLighter = (build: string, lighter: readonly number[]) => {
  const which =
    lighter.length === 1
      ? `Week ${lighter[0]} is`
      : `Weeks ${lighter.slice(0, -1).join(', ')} and ${lighter[lighter.length - 1]} are`
  return `${build} ${which} lighter so you recover before the next block.`.trim()
}
export const workoutsTitle = 'Workouts in this block'
export const startInstead = 'Start this day instead'
export const coachInputs = 'What the coach used for this block'
export const newBlock = 'Ask for a new block'

// ---------- the coach's words ----------
export const coachBrief = "Coach's brief"
export const close = 'Close'
export const whatChangedTitle = 'What changed and why'
export const whatChangedIntro = (block: string) =>
  `How ${block} differs from your last block, based on how your workouts went.`
export const whatChangedGotIt = 'Got it'

// ---------- the shell (PlanView) ----------
export const refreshFailed = 'Could not refresh your data. What you see may be out of date.'
export const retry = 'Retry'
export const preferencesBoth =
  'Your profile needs a few more answers, and we added new equipment options.'
export const preferencesEquipment = 'We added new equipment options. Review yours.'
export const preferencesIncomplete =
  "Your preferences aren't complete, so your block may not be personalised."
export const preferencesComplete = 'Complete now'
export const preferencesReview = 'Review now'
/** Under Today: "12 workouts · 3 weeks streak". */
export const footer = (workouts: number, weeks: number) =>
  `${plural(workouts, { one: `${workouts} workout`, other: `${workouts} workouts` })} · ${plural(weeks, { one: `${weeks} week streak`, other: `${weeks} weeks streak` })}`
export const loading = 'Loading…'

// ---------- the Progress tab's frame ----------
export const progressOffline = 'Progress needs a connection the first time.'
export const historyFailed = "Couldn't load your history."

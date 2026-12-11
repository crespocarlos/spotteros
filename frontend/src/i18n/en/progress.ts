// The Progress tab's statistics (`StatsBody`, a lazy chunk): the summary, History, Charts, Exercises and the
// sentences `stats/progress.ts` and `stats/blocks.ts` write. Exercise and muscle group names are coach data and
// arrive untranslated. One export per message: consumers `import * as progress`, so the names minify
// (docs/i18n.md). The records and arrays are data, indexed at runtime.
import type { PluralForms } from '../format.ts'
import { plural } from '../format.ts'

type Status = 'below' | 'within' | 'above'

const workouts = (n: number) => plural(n, { one: `${n} workout`, other: `${n} workouts` })

export const tabHistory = 'History'
export const tabCharts = 'Charts'
export const tabExercises = 'Exercises'
export const sectionsLabel = 'Progress sections'

// ---------- the summary tiles ----------
export const summaryLabel = 'Summary'
export const weekValue = (done: number, target: number) => `${done} of ${target}`
export const weekLabel = 'workouts this week'
export const weekNote = "the plan's days"
export const streakLabel = (weeks: number) =>
  plural(weeks, { one: 'week streak', other: 'weeks streak' })
export const streakNote = 'weeks that met the plan'
export const noneYet = 'None yet'
export const lastLabel = 'last workout'
export const recordsLabel = (n: number) =>
  plural(n, { one: 'personal record', other: 'personal records' })
export const recordsNote = 'in the last 30 days'

// ---------- shared sentences ----------
export const retry = 'Retry'
export const setsFailed = "Couldn't load your sets."
export const thisWeekSoFar = 'This week so far'
export const thisWeek = 'This week'
export const weekOf = (day: string) => `Week of ${day}`
/** The unlock line's nouns: a chart counts workouts, rated workouts or workouts with sets. */
export const nounWorkout = { one: 'workout', other: 'workouts' } satisfies PluralForms
export const nounRatedWorkout = {
  one: 'rated workout',
  other: 'rated workouts',
} satisfies PluralForms
export const nounWorkoutWithSets = {
  one: 'workout with sets',
  other: 'workouts with sets',
} satisfies PluralForms
/** `noun` is already in the form `missing` asks for. */
export const logMore = (missing: number, have: number, need: number, noun: string) =>
  `Log ${missing} more ${noun} to see this chart (${have} of ${need} so far).`
/** "2 Nov 2025", when a range crosses a year. */
export const dayWithYear = (day: string, year: string) => `${day} ${year}`
export const range = (from: string, to: string) => `${from} – ${to}`

// ---------- History ----------
export const historyTitle = 'Your workouts'
export const historyEmpty =
  'Finish your first workout and it shows up here, with a calendar of the days you trained.'
export const previousMonth = 'Previous month'
export const nextMonth = 'Next month'
export const previousIcon = '‹'
export const nextIcon = '›'
/** Monday first. */
export const weekdayInitials = ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as const
export const calendarNote = (summary: string) =>
  `Filled days with a dot are days you trained. ${summary}`
export const heatmapTitle = 'Last 6 months'
export const heatmapNote = (summary: string) =>
  `${summary} A lighter square is a day with two workouts.`
export const monthNone = (label: string) => `${label}: no workouts.`
export const monthDays = (label: string, days: readonly number[]) =>
  `${label}: ${plural(days.length, { one: `${days.length} workout day`, other: `${days.length} workout days` })}, on the ${days.join(', ')}.`
export const heatmapNone = (months: number) => `No workouts in the last ${months} months.`
export const heatmap = (count: number, months: number, month: string, top: number) =>
  `${workouts(count)} in the last ${months} months, most in ${month} (${top}).`

// ---------- the workout list and the block comparison ----------
export const blocksEarlier = 'Earlier workouts'
/** A second block with the same name. */
export const blockDuplicate = (label: string, n: number) => `${label} #${n}`
export const blockWithRange = (label: string, range: string) => `${label} (${range})`
export const blockDoneOf = (done: number, planned: number) => `${done} of ${planned} workouts`
export const noEffort = 'no effort rated'
export const blockEffort = (word: string, avg: string) => `effort ${word} ${avg}`
export const noLength = 'no length'
export const blockMinutes = (minutes: number) => `${minutes} min`
export const current = 'Current'
/** The block button's spoken name: its label, the range when the label has none, then the summary. */
export const blockAriaLabel = (
  label: string,
  range: string | null,
  current: boolean,
  parts: readonly string[],
  estimated: boolean,
) =>
  `${label}${range === null ? '' : `, ${range}`}${current ? ', current' : ''}, ${parts.join(', ')}${estimated ? ', estimated' : ''}`
export const effortOutOf5 = (word: string, avg: string) => `${word} ${avg}/5`
export const noWorkouts = 'No workouts in this block yet.'
export const rated = (word: string, effort: number) => `${word} · ${effort}/5`
export const rate = 'Rate effort'
export const rateFor = (workout: string) => `Rate effort for ${workout}`
export const notRated = 'Not rated'
export const showMore = (n: number) => `Show ${n} more`
export const firstInProgress = (done: number) =>
  `Your first block is in progress: ${plural(done, { one: `${done} workout`, other: `${done} workouts` })} so far.`
export const compareCaption = 'Compare blocks'
export const compareBlock = 'Block'
export const compareDone = 'Done'
export const compareEffort = 'Effort'
export const compareMinutes = 'Minutes'
export const compareDoneOf = (done: number, planned: number) => `${done} of ${planned}`
export const compareEstimated = ' (estimated plan)'
export const compareEffortValue = (word: string, avg: string) => `${word} ${avg}`
export const compareShowLast = (n: number) => `Show the last ${n} blocks`
export const compareAll = (n: number) => `All blocks (${n})`

// ---------- Charts ----------
export const chartsTitle = 'Charts'
export const chartsEmpty =
  'Your first workout unlocks the charts. Each one answers a question about your training.'
export const chartLoading = (title: string) => `Loading ${title}`
export const confirmSets = (unlock: string) =>
  `Confirm sets in your workouts to see this chart: tap the numbered circles under an exercise. ${unlock}`
export const logWeight = (unlock: string) =>
  `Log weight and reps in a workout to see how your week compares with the coach's range. ${unlock}`
export const tapColumn = 'Tap a column to read its value.'
export const pickColumn = (title: string) => `${title}: pick a column`
export const pickRow = (title: string) => `${title}: pick a row`
export const tapRow = 'Tap a row to read it. The dashed box is the weekly range.'
export const chartColumn = 'Column'
export const chartDetail = 'Detail'
export const chartPlanned = 'Planned'
export const chartNone = 'none'

export const weeklyTitle = 'Workouts per week'
export const weeklyValueHead = 'Workouts'
export const weeklyLegend =
  'A solid bar met the plan; an outlined bar did not. The dashed line is the plan.'
export const weeklyTarget = (n: number) => `Plan: ${n}`
export const weeklyDetail = (lead: string, count: number, target: number) =>
  `${lead}: ${count} of ${plural(target, { one: `${target} planned workout`, other: `${target} planned workouts` })}`
export const weeklyTakeaway = (done: number, target: number) =>
  plural(target, {
    one: `You trained ${done} of ${target} planned day this week`,
    other: `You trained ${done} of ${target} planned days this week`,
  })
export const weeklySummary = (weeks: number, target: number, met: number) =>
  `Workouts per week over the last ${weeks} weeks against a plan of ${target}. You met the plan in ${met} of ${weeks} weeks.`

export const effortTitle = 'How hard your workouts felt'
export const effortEmpty = (unlock: string) =>
  `Rate how hard each workout felt, right after it or from the History tab. ${unlock}`
export const effortSummary = (count: number, low: number, high: number) =>
  `Effort from 1 easy to 5 as hard as you can go, for your last ${count} rated workouts. The coach reads an average at or below ${low} as easy and at or above ${high} as very hard.`
export const effortValueHead = 'Effort'
export const effortEasyBand = 'Easy: coach adds sets'
export const effortHardBand = 'Very hard: coach eases off'
export const effortLegend = 'The shaded bands are where the coach changes your next block.'
export const effortDetail = (day: string, workout: string, value: number) =>
  `${day}: ${workout}, effort ${value} of 5`
export const effortLead = (count: number, avg: string) =>
  `Your last ${plural(count, { one: `${count} rated workout`, other: `${count} rated workouts` })} averaged ${avg} out of 5`
export const effortTwoHard = (lead: string) =>
  `${lead}, and your last two were very hard. The coach may start your next block lighter.`
export const effortVeryHard = (lead: string) => `${lead}: very hard.`
export const effortEasy = (lead: string) => `${lead}: easy.`
export const effortMiddle = (lead: string) => `${lead}: a solid middle.`

export const durationTitle = 'How long your workouts take'
export const durationEmpty = (unlock: string) =>
  `${unlock} Workouts with no timer or over 6 hours are left out.`
export const durationSummary = (count: number) =>
  `Minutes per workout for your last ${count} workouts, with the planned minutes of each day as a short dash.`
export const durationValueHead = 'Minutes'
export const durationReferenceHead = 'Planned minutes'
export const durationLegend =
  'Dots are your workouts; short dashes are the minutes the coach planned.'
export const durationDetail = (
  day: string,
  workout: string,
  minutes: number,
  planned: number | null,
) => `${day}: ${workout}, ${minutes} min${planned === null ? '' : ` (planned ${planned} min)`}`
export const durationLead = (count: number, median: number) =>
  plural(count, {
    one: `Your last workout took ${median} min`,
    other: `Your last ${count} workouts took ${median} min`,
  })
export const durationNoPlan = (lead: string, count: number) =>
  plural(count, { one: `${lead}.`, other: `${lead}, typically.` })
export const durationClose = (lead: string, plan: number) =>
  `${lead}, close to the ${plan} min planned.`
export const durationLonger = (lead: string, gap: number, plan: number) =>
  `${lead}, ${gap} min longer than the ${plan} min planned.`
export const durationShorter = (lead: string, gap: number, plan: number) =>
  `${lead}, ${gap} min shorter than the ${plan} min planned.`

export const e1rmExercise = 'Exercise'
export const e1rmOption = (name: string, count: number) => `${name} (${count})`
export const e1rmTitle = (name: string) => `${name}: estimated one-rep max`
export const e1rmSummary = (name: string, unitName: string, count: number, records: number) =>
  `Estimated heaviest single rep of ${name} in ${unitName}, worked out from your best set of each workout, over ${count} workouts. ${records} personal ${plural(records, { one: 'record', other: 'records' })}.`
export const e1rmValueHead = (unit: string) => `Estimated one-rep max (${unit})`
export const e1rmLegend =
  'Worked out from weight and reps (weight × (1 + reps ÷ 30)), sets of 1 to 12 reps. A star marks a new best.'
export const e1rmDetail = (day: string, name: string, weight: string, pr: boolean) =>
  `${day}: ${name}, about ${weight} for one rep${pr ? ', a personal record' : ''}`
export const e1rmOnce = (name: string, weight: string) =>
  `${name}: about ${weight} for one rep. Log it once more to see a trend.`
export const e1rmUp = (change: number, unit: string) => `up ${change} ${unit}`
export const e1rmDown = (change: number, unit: string) => `down ${change} ${unit}`
export const e1rmUnchanged = 'unchanged'
export const e1rmLead = (name: string, weight: string, change: string, since: string) =>
  `${name}: about ${weight} for one rep, ${change} since ${since}`
export const e1rmWithRecords = (lead: string, records: number) =>
  `${lead}, with ${plural(records, { one: `${records} personal record`, other: `${records} personal records` })}.`
export const e1rmPlain = (lead: string) => `${lead}.`

export const volumeTitle = 'Weight lifted per week'
export const volumeSummary = (weeks: number, unitName: string, deload: boolean) =>
  `Total weight times reps for each of the last ${weeks} weeks, in ${unitName}. ${deload ? 'The deload week is shaded and labelled.' : ''}`
/** By weight unit. */
export const volumeValueHead = { kg: 'Kilograms lifted', lb: 'Pounds lifted' }
export const volumeLegend =
  'Weight × reps of every set you logged. A shaded column is the lighter deload week.'
export const volumeShade = 'Deload'
export const volumeDetail = (lead: string, load: string, deload: boolean) =>
  `${lead}: ${load} lifted${deload ? ' (deload week, lighter on purpose)' : ''}`
export const volumeNone = 'No sets logged yet this week.'
export const volumeLead = (load: string) => `You lifted ${load} this week`
export const volumeDeload = (lead: string) =>
  `${lead}. This is the deload week: lighter on purpose.`
export const volumePlain = (lead: string) => `${lead}.`
export const volumeAfterDeload = (lead: string) => `${lead}, back up after the deload week.`
export const volumeSame = (lead: string) => `${lead}, the same as last week.`
export const volumeMore = (lead: string, pct: number) => `${lead}, ${pct}% more than last week.`
export const volumeLess = (lead: string, pct: number) => `${lead}, ${pct}% less than last week.`

export const hardSetsTitle = 'Hard sets per muscle group'
export const hardSetsEarlier = 'Earlier week'
export const hardSetsEarlierButton = '‹ Earlier'
export const hardSetsLater = 'Later week'
export const hardSetsLaterButton = 'Later ›'
/** By status. */
export const hardSetsStatusWord: Record<Status, string> = {
  below: 'low',
  within: 'in range',
  above: 'high',
}
/** By status. */
export const hardSetsStatus: Record<Status, string> = {
  below: 'below the range',
  above: 'above the range',
  within: 'in the range',
}
export const hardSetsDetail = (
  group: string,
  n: number,
  min: number,
  max: number,
  status: string,
) =>
  `${group}: ${plural(n, { one: `${n} hard set`, other: `${n} hard sets` })} against ${min} to ${max}, ${status}`
export const hardSetsWhenCurrent = 'so far this week'
export const hardSetsWhenPast = 'that week'
export const hardSetsUnknownOnly = 'Your muscle groups appear from your next block.'
export const hardSetsNone = (when: string) => `No sets logged ${when}.`
export const hardSetsAllMet = (when: string) =>
  `Every muscle group is inside or above its weekly range ${when}.`
/** `names`: up to three groups; `count`: how many are below in all. */
export const hardSetsBelow = (names: readonly string[], count: number, when: string) => {
  const list =
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
  const verb = count > 3 ? 'and more are' : count === 1 ? 'is' : 'are'
  return `${list} ${verb} below the weekly range ${when}.`
}
/** Sets of exercises outside the block. */
export const hardSetsUncounted = (n: number) =>
  `${plural(n, { one: `${n} set`, other: `${n} sets` })} of exercises outside this block are not counted.`
/** `uncounted`: sets of exercises outside the block, 0 when the sentence is left out. */
export const hardSetsSummary = (when: string, details: readonly string[], uncounted: number) =>
  `Hard sets per muscle group ${when}, against the coach's weekly range. ${details.join('. ')}.${uncounted > 0 ? ` ${hardSetsUncounted(uncounted)}` : ''}`
export const hardSetsTableGroup = 'Muscle group'
export const hardSetsTableSets = 'Hard sets'
export const hardSetsTableRange = 'Range'
export const hardSetsTableStatus = 'Status'
export const hardSetsTableRangeValue = (min: number, max: number) => `${min} to ${max}`

// ---------- Exercises ----------
export const exercisesTitle = 'Your lifts'
export const exercisesLoading = 'Loading your lifts'
export const exercisesEmpty =
  'Confirm sets in a workout (tap the numbered circles under an exercise) and your estimated one-rep max for each weighted exercise shows up here, with your best reps and holds for the rest. One workout unlocks the list; two unlock a trend.'
export const strength = 'Strength'
export const strengthEmpty = 'Add weight on weighted exercises to see strength trends.'
export const bests = 'Personal bests'
export const bestsNote = 'Your best estimated one-rep max for each exercise.'
export const exerciseRecords = (n: number) =>
  ` · ${plural(n, { one: `${n} record`, other: `${n} records` })}`
export const showFewer = 'Show fewer'
export const showAll = (n: number) => `Show all ${n}`
export const repsTitle = 'Bodyweight reps'
export const repsNote = 'Your most reps in one set for each exercise.'
export const repsUnit = 'reps'
export const holdsTitle = 'Timed holds'
export const holdsNote = 'Your longest hold for each exercise.'
export const holdsUnit = 's'
export const best = (value: number, unit: string) => `${value} ${unit}`

// ---------- calendar words only Progress uses ----------
/** Sunday first, as `Date.getUTCDay()` counts. */
export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
/** "9 Nov". */
export const dayMonth = (day: number, month: string) => `${day} ${month}`
/** "Thu 26 Nov": `date` is a `dayMonth`. */
export const weekdayDate = (weekday: string, date: string) => `${weekday} ${date}`

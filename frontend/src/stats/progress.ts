// What the Progress tab shows, as plain numbers and sentences. Every function is pure: sessions and
// sets in, buckets, series and a takeaway out; the charts only draw them. Days are LOCAL
// (`localDay`), weeks run Monday to Sunday (the same weeks as the streak), and a workout length of 0
// or above 6 hours never counts (`durationStats`).
import type { SessionRow, SetRow } from '../types.ts'
import { blockWeekCount, daysBetween } from '../utils/dates.ts'
import { displayWeight, formatLoad, formatWeight, type WeightUnit } from '../utils/units.ts'
import { type Band, EFFORT_HIGH, EFFORT_LOW, EFFORT_RECENT, groupOfMuscle } from './bands.ts'
import { durationStats, isCountedDuration } from './duration.ts'
import { localDay } from './localDay.ts'
import { shiftDay, weekStart } from './weeks.ts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "2026-11-09" as "9 Nov". */
export const shortDay = (day: string): string =>
  `${Number(day.slice(8, 10))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''}`

const plural = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`

/** How many weeks the weekly charts show. */
const WEEKS_SHOWN = 12
/** How many workouts the per-workout charts show (the latest). */
const WORKOUTS_SHOWN = 30
/** Workouts (or rated workouts) a chart needs before it draws a trend: below it the tab says how many are missing. */
export const MIN_FOR_TREND = 3
/** Epley's estimate is only trusted up to this many reps; a longer set says more about endurance. */
const E1RM_MAX_REPS = 12
const DAY_MS = 86_400_000

/** What the charts need of a workout. */
type SessionLike = Pick<SessionRow, 'id' | 'logged_at' | 'duration_seconds' | 'effort' | 'day'>

/** Unlock line for a chart with too little data: how many more workouts it needs. */
export const unlockText = (
  have: number,
  need: number,
  noun = 'workout',
  nouns = `${noun}s`,
): string => {
  const missing = Math.max(0, need - have)
  return missing === 0
    ? ''
    : `Log ${missing} more ${missing === 1 ? noun : nouns} to see this chart (${have} of ${need} so far).`
}

// ---------- weekly workouts against the plan ----------

interface WeekCount {
  start: string
  label: string
  count: number
  met: boolean
  detail: string
}

export interface WeeklyWorkouts {
  weeks: WeekCount[]
  target: number
  thisWeek: number
  takeaway: string
  summary: string
}

/** Distinct workout days per week for the last `weeks` weeks, the current one last. */
export const weeklyWorkouts = (
  days: readonly string[],
  target: number,
  today: string,
  weeks = WEEKS_SHOWN,
): WeeklyWorkouts => {
  const perWeek = new Map<string, Set<string>>()
  for (const day of days) {
    const start = weekStart(day)
    const set = perWeek.get(start) ?? new Set<string>()
    set.add(day)
    perWeek.set(start, set)
  }
  const current = weekStart(today)
  const out: WeekCount[] = []
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const start = shiftDay(current, -7 * i)
    const count = perWeek.get(start)?.size ?? 0
    const lead = i === 0 ? 'This week so far' : `Week of ${shortDay(start)}`
    out.push({
      start,
      label: shortDay(start),
      count,
      met: count >= target,
      detail: `${lead}: ${count} of ${plural(target, 'planned workout')}`,
    })
  }
  const thisWeek = out[out.length - 1]?.count ?? 0
  const metWeeks = out.filter((w) => w.met).length
  return {
    weeks: out,
    target,
    thisWeek,
    takeaway: `You trained ${thisWeek} of ${target} planned ${target === 1 ? 'day' : 'days'} this week`,
    summary: `Workouts per week over the last ${weeks} weeks against a plan of ${target}. You met the plan in ${metWeeks} of ${weeks} weeks.`,
  }
}

// ---------- effort ----------

export interface EffortPoint {
  id: number
  day: string
  label: string
  value: number
  detail: string
}

/** Rated workouts, oldest first, the latest `WORKOUTS_SHOWN`. */
export const effortPoints = (sessions: readonly SessionLike[]): EffortPoint[] =>
  sessions
    .filter((s) => s.effort !== null && localDay(s.logged_at) !== '')
    .slice(-WORKOUTS_SHOWN)
    .map((s) => {
      const day = localDay(s.logged_at)
      const value = s.effort as number
      return {
        id: s.id,
        day,
        label: shortDay(day),
        value,
        detail: `${shortDay(day)}: ${s.day}, effort ${value} of 5`,
      }
    })

const oneDecimal = (n: number): string => (Math.round(n * 10) / 10).toFixed(1)

/**
 * The last ratings in one sentence. The coach starts a block lighter only when each of the last two
 * ratings is at least `EFFORT_HIGH`, so that is the only case that says so; any other average is
 * stated as a number and a word, without claiming what the coach will do.
 */
export const effortTakeaway = (points: readonly EffortPoint[]): string => {
  const recent = points.slice(-EFFORT_RECENT)
  if (recent.length === 0) return ''
  const avg = recent.reduce((a, p) => a + p.value, 0) / recent.length
  const lead = `Your last ${plural(recent.length, 'rated workout')} averaged ${oneDecimal(avg)} out of 5`
  const lastTwo = points.slice(-2)
  if (lastTwo.length === 2 && lastTwo.every((p) => p.value >= EFFORT_HIGH)) {
    return `${lead}, and your last two were very hard. The coach may start your next block lighter.`
  }
  if (avg >= EFFORT_HIGH) return `${lead}: very hard.`
  if (avg <= EFFORT_LOW) return `${lead}: easy.`
  return `${lead}: a solid middle.`
}

// ---------- duration against the plan ----------

export interface DurationPoint {
  id: number
  day: string
  label: string
  minutes: number
  planned: number | null
  detail: string
}

/** Counted workout lengths in minutes, oldest first, with the day's planned minutes when the block has them. */
export const durationPoints = (
  sessions: readonly SessionLike[],
  planned: ReadonlyMap<string, number>,
): DurationPoint[] =>
  sessions
    .filter((s) => isCountedDuration(s.duration_seconds) && localDay(s.logged_at) !== '')
    .slice(-WORKOUTS_SHOWN)
    .map((s) => {
      const day = localDay(s.logged_at)
      const minutes = Math.round(s.duration_seconds / 60)
      const plan = planned.get(s.day) ?? null
      return {
        id: s.id,
        day,
        label: shortDay(day),
        minutes,
        planned: plan,
        detail: `${shortDay(day)}: ${s.day}, ${minutes} min${plan === null ? '' : ` (planned ${plan} min)`}`,
      }
    })

export const durationTakeaway = (points: readonly DurationPoint[]): string => {
  const recent = points.slice(-8)
  if (recent.length === 0) return ''
  const median = durationStats(recent.map((p) => p.minutes * 60)).medianMinutes ?? 0
  const plans = recent.flatMap((p) => (p.planned === null ? [] : [p.planned]))
  const lead =
    recent.length === 1
      ? `Your last workout took ${median} min`
      : `Your last ${recent.length} workouts took ${median} min`
  if (plans.length === 0) return recent.length === 1 ? `${lead}.` : `${lead}, typically.`
  const plan = Math.round(plans.reduce((a, b) => a + b, 0) / plans.length)
  const gap = median - plan
  if (Math.abs(gap) <= 5) return `${lead}, close to the ${plan} min planned.`
  return `${lead}, ${Math.abs(gap)} min ${gap > 0 ? 'longer' : 'shorter'} than the ${plan} min planned.`
}

// ---------- estimated one-rep max ----------

/** Epley's estimate: `weight × (1 + reps / 30)`, and the weight itself for a single. */
export const epley = (weightKg: number, reps: number): number =>
  reps <= 1 ? weightKg : weightKg * (1 + reps / 30)

const round1 = (n: number): number => Math.round(n * 10) / 10

export interface E1rmPoint {
  sessionId: number
  day: string
  label: string
  value: number
  /** A new best: higher than every earlier workout. The first workout is the baseline, not a record. */
  pr: boolean
  detail: string
}

export interface ExerciseProgress {
  key: string
  name: string
  points: E1rmPoint[]
  best: number
  latest: number
  records: number
}

const sessionDays = (
  sessions: readonly Pick<SessionRow, 'id' | 'logged_at'>[],
): Map<number, string> =>
  new Map(
    sessions.flatMap((s) => {
      const day = localDay(s.logged_at)
      return day === '' ? [] : [[s.id, day] as const]
    }),
  )

/** A confirmed set of any kind counts as a hard set: at least one rep, or a hold of at least a second. */
const isHardSet = (s: Pick<SetRow, 'reps' | 'seconds'>): boolean =>
  s.reps !== null ? s.reps >= 1 : (s.seconds ?? 0) > 0

/** "barbell-bench-press" as "Barbell bench press" for a key the block does not name. */
const humanizeKey = (key: string): string => {
  const words = key.replace(/-/g, ' ').trim()
  return words === '' ? key : words.charAt(0).toUpperCase() + words.slice(1)
}

/**
 * The estimated 1RM of every exercise with at least one counted set (weight above 0, 1 to 12 reps),
 * best of each workout, oldest first, with the workouts that set a record marked. Only weight and
 * reps sets count: bodyweight reps and holds have their own view (`bodyProgress`). The values are
 * kilograms; `unit` is only the one the `detail` sentences are written in.
 */
export const exerciseProgress = (
  sets: readonly SetRow[],
  sessions: readonly Pick<SessionRow, 'id' | 'logged_at'>[],
  names: ReadonlyMap<string, string>,
  unit: WeightUnit = 'kg',
): ExerciseProgress[] => {
  const days = sessionDays(sessions)
  const best = new Map<string, Map<number, number>>()
  for (const s of sets) {
    if (
      s.weight_kg <= 0 ||
      s.reps === null ||
      s.reps < 1 ||
      s.reps > E1RM_MAX_REPS ||
      !days.has(s.session_id)
    )
      continue
    const bySession = best.get(s.exercise_key) ?? new Map<number, number>()
    bySession.set(
      s.session_id,
      Math.max(bySession.get(s.session_id) ?? 0, epley(s.weight_kg, s.reps)),
    )
    best.set(s.exercise_key, bySession)
  }
  const out: ExerciseProgress[] = []
  for (const [key, bySession] of best) {
    const name = names.get(key) ?? humanizeKey(key)
    const ordered = [...bySession.entries()]
      .map(([sessionId, value]) => ({
        sessionId,
        day: days.get(sessionId) ?? '',
        value: round1(value),
      }))
      .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sessionId - b.sessionId))
    let top = 0
    const points = ordered.map((p, i): E1rmPoint => {
      const pr = i > 0 && p.value > top
      top = Math.max(top, p.value)
      return {
        ...p,
        label: shortDay(p.day),
        pr,
        detail: `${shortDay(p.day)}: ${name}, about ${formatWeight(p.value, unit)} for one rep${pr ? ', a personal record' : ''}`,
      }
    })
    out.push({
      key,
      name,
      points,
      best: top,
      latest: points[points.length - 1]?.value ?? 0,
      records: points.filter((p) => p.pr).length,
    })
  }
  return out.sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name))
}

interface BodyPoint {
  sessionId: number
  day: string
  label: string
  value: number
  /** A new best: more than every earlier workout. The first workout is the baseline. */
  pr: boolean
}

/** An exercise logged in reps (bodyweight) or in seconds (a hold): the best set of each workout. */
export interface BodyProgress {
  key: string
  name: string
  unit: 'reps' | 'seconds'
  points: BodyPoint[]
  best: number
  latest: number
  records: number
}

/**
 * Bodyweight reps (sets at 0 kg with reps) and timed holds (sets with seconds), per exercise: the
 * best set of each workout, oldest first. A record is the most reps in a set, or the longest hold.
 */
export const bodyProgress = (
  sets: readonly SetRow[],
  sessions: readonly Pick<SessionRow, 'id' | 'logged_at'>[],
  names: ReadonlyMap<string, string>,
): { reps: BodyProgress[]; holds: BodyProgress[] } => {
  const days = sessionDays(sessions)
  const reps = new Map<string, Map<number, number>>()
  const holds = new Map<string, Map<number, number>>()
  const keep = (into: Map<string, Map<number, number>>, s: SetRow, value: number): void => {
    const bySession = into.get(s.exercise_key) ?? new Map<number, number>()
    bySession.set(s.session_id, Math.max(bySession.get(s.session_id) ?? 0, value))
    into.set(s.exercise_key, bySession)
  }
  for (const s of sets) {
    if (!days.has(s.session_id)) continue
    if (s.seconds !== null && s.seconds !== undefined) {
      if (s.seconds > 0) keep(holds, s, s.seconds)
    } else if (s.weight_kg === 0 && s.reps !== null && s.reps >= 1) keep(reps, s, s.reps)
  }
  const build = (
    from: Map<string, Map<number, number>>,
    unit: 'reps' | 'seconds',
  ): BodyProgress[] =>
    [...from]
      .map(([key, bySession]) => {
        const ordered = [...bySession]
          .map(([sessionId, value]) => ({ sessionId, day: days.get(sessionId) ?? '', value }))
          .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : a.sessionId - b.sessionId))
        let top = 0
        const points = ordered.map((p, i): BodyPoint => {
          const pr = i > 0 && p.value > top
          top = Math.max(top, p.value)
          return { ...p, label: shortDay(p.day), pr }
        })
        return {
          key,
          name: names.get(key) ?? humanizeKey(key),
          unit,
          points,
          best: top,
          latest: points[points.length - 1]?.value ?? 0,
          records: points.filter((p) => p.pr).length,
        }
      })
      .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name))
  return { reps: build(reps, 'reps'), holds: build(holds, 'seconds') }
}

/** Bodyweight and hold records set within `days` days of `today`. */
export const recentBodyRecords = (
  body: { reps: readonly BodyProgress[]; holds: readonly BodyProgress[] },
  today: string,
  days = 30,
): number => {
  const since = shiftDay(today, -days)
  return [...body.reps, ...body.holds].reduce(
    (n, e) => n + e.points.filter((p) => p.pr && p.day >= since).length,
    0,
  )
}

export const e1rmTakeaway = (p: ExerciseProgress, unit: WeightUnit = 'kg'): string => {
  const first = p.points[0]
  if (!first) return ''
  const latest = formatWeight(p.latest, unit)
  if (p.points.length === 1)
    return `${p.name}: about ${latest} for one rep. Log it once more to see a trend.`
  const change = round1(displayWeight(p.latest, unit) - displayWeight(first.value, unit))
  const verb =
    change > 0
      ? `up ${change} ${unit}`
      : change < 0
        ? `down ${Math.abs(change)} ${unit}`
        : 'unchanged'
  const lead = `${p.name}: about ${latest} for one rep, ${verb} since ${first.label}`
  return p.records > 0 ? `${lead}, with ${plural(p.records, 'personal record')}.` : `${lead}.`
}

/** Personal records set within `days` days of `today`, and the latest one. */
export const recentRecords = (
  progress: readonly ExerciseProgress[],
  today: string,
  days = 30,
): { count: number; latest: { name: string; value: number; day: string } | null } => {
  const since = shiftDay(today, -days)
  let count = 0
  let latest: { name: string; value: number; day: string } | null = null
  for (const ex of progress) {
    for (const p of ex.points) {
      if (!p.pr || p.day < since) continue
      count += 1
      if (!latest || p.day > latest.day) latest = { name: ex.name, value: p.value, day: p.day }
    }
  }
  return { count, latest }
}

// ---------- weekly volume load ----------

export interface VolumeWeek {
  start: string
  label: string
  load: number
  /** The week is the block's deload week. */
  deload: boolean
  detail: string
}

export interface DateRange {
  from: string
  to: string
}

/** The weeks of a block saved before blocks could differ in length (and the fallback without a `to_date`). */
const LEGACY_BLOCK_WEEKS = 4

/**
 * The date ranges of the current block's deload weeks (`deloadWeeks` are 1-based weeks of the block:
 * its last week, and the one before it too after an early deload). A block saved before the schedule
 * listed them has its last week, which is the weeks between `fromDate` and `toDate` (the fourth when
 * `toDate` is not given). Earlier blocks are not known, so their weeks are never shaded.
 */
export const deloadRange = (
  fromDate: string,
  deloadWeeks: readonly number[] | undefined = undefined,
  toDate: string | undefined = undefined,
): DateRange[] => {
  const weeks = toDate ? blockWeekCount(daysBetween(fromDate, toDate) + 1) : LEGACY_BLOCK_WEEKS
  return (deloadWeeks && deloadWeeks.length > 0 ? deloadWeeks : [weeks])
    .filter((w) => Number.isInteger(w) && w >= 1 && w <= weeks)
    .map((w) => ({ from: shiftDay(fromDate, 7 * (w - 1)), to: shiftDay(fromDate, 7 * w - 1) }))
}

/**
 * Weight times reps of every set, per week (bodyweight sets with no weight add nothing). The loads are
 * kilograms; `unit` is only the one the `detail` sentences are written in.
 */
export const weeklyVolume = (
  sets: readonly SetRow[],
  sessions: readonly Pick<SessionRow, 'id' | 'logged_at'>[],
  today: string,
  deload: readonly DateRange[],
  { weeks = WEEKS_SHOWN, unit = 'kg' }: { weeks?: number; unit?: WeightUnit } = {},
): VolumeWeek[] => {
  const days = sessionDays(sessions)
  const load = new Map<string, number>()
  for (const s of sets) {
    const day = days.get(s.session_id)
    if (!day) continue
    const start = weekStart(day)
    load.set(start, (load.get(start) ?? 0) + s.weight_kg * (s.reps ?? 0))
  }
  const current = weekStart(today)
  const out: VolumeWeek[] = []
  for (let i = weeks - 1; i >= 0; i -= 1) {
    const start = shiftDay(current, -7 * i)
    // A week is a deload week when most of it (4 days or more) falls in one of the block's deload weeks.
    let isDeload = false
    for (const range of deload) {
      let overlap = 0
      for (let d = 0; d < 7; d += 1) {
        const day = shiftDay(start, d)
        if (day >= range.from && day <= range.to) overlap += 1
      }
      if (overlap >= 4) isDeload = true
    }
    const value = Math.round(load.get(start) ?? 0)
    out.push({
      start,
      label: shortDay(start),
      load: value,
      deload: isDeload,
      detail: `${i === 0 ? 'This week so far' : `Week of ${shortDay(start)}`}: ${formatLoad(value, unit)} lifted${isDeload ? ' (deload week, lighter on purpose)' : ''}`,
    })
  }
  return out
}

export const volumeTakeaway = (weeks: readonly VolumeWeek[], unit: WeightUnit = 'kg'): string => {
  const now = weeks[weeks.length - 1]
  const before = weeks[weeks.length - 2]
  if (!now) return ''
  if (now.load === 0) return 'No sets logged yet this week.'
  const lead = `You lifted ${formatLoad(now.load, unit)} this week`
  if (now.deload) return `${lead}. This is the deload week: lighter on purpose.`
  if (!before || before.load === 0) return `${lead}.`
  const change = Math.round(((now.load - before.load) / before.load) * 100)
  if (before.deload) return `${lead}, back up after the deload week.`
  if (change === 0) return `${lead}, the same as last week.`
  return `${lead}, ${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than last week.`
}

// ---------- weekly hard sets per muscle group ----------

interface MuscleRow {
  group: string
  sets: number
  min: number
  max: number
  status: 'below' | 'within' | 'above'
  detail: string
}

/** The muscles an exercise trains, as the schedule lists them. */
export interface MuscleInfo {
  primary: readonly string[]
  secondary: readonly string[]
}

export interface HardSets {
  week: string
  rows: MuscleRow[]
  /** Sets of exercises whose muscles are not known (not in the current block, or a block saved before muscles). */
  unknownSets: number
  takeaway: string
  summary: string
}

const listNames = (names: readonly string[]): string =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

/**
 * Hard sets (every logged set with at least one rep) in the week starting `week`, per banded muscle
 * group against the coach's range, weighted like the coach's own volume (`weeklyVolume` in
 * `coach/plan/volume.ts`): a set counts 1 for each group its primary muscles belong to and 0.5 for
 * each further group its secondary muscles belong to.
 */
export const hardSetsForWeek = (
  sets: readonly SetRow[],
  sessions: readonly Pick<SessionRow, 'id' | 'logged_at'>[],
  muscles: ReadonlyMap<string, MuscleInfo>,
  bands: Readonly<Record<string, Band>>,
  week: string,
  isCurrentWeek: boolean,
): HardSets => {
  const days = sessionDays(sessions)
  const counts = new Map<string, number>()
  let unknownSets = 0
  for (const s of sets) {
    const day = days.get(s.session_id)
    if (!day || weekStart(day) !== week || !isHardSet(s)) continue
    const known = muscles.get(s.exercise_key)
    if (!known) {
      unknownSets += 1
      continue
    }
    const primary = new Set(known.primary.map(groupOfMuscle))
    for (const group of primary) if (group) counts.set(group, (counts.get(group) ?? 0) + 1)
    for (const group of new Set(known.secondary.map(groupOfMuscle))) {
      if (group && !primary.has(group)) counts.set(group, (counts.get(group) ?? 0) + 0.5)
    }
  }
  const rows: MuscleRow[] = Object.entries(bands).map(([group, band]) => {
    const n = Math.round((counts.get(group) ?? 0) * 10) / 10
    const status = n < band.min ? 'below' : n > band.max ? 'above' : 'within'
    const word =
      status === 'below'
        ? 'below the range'
        : status === 'above'
          ? 'above the range'
          : 'in the range'
    return {
      group,
      sets: n,
      min: band.min,
      max: band.max,
      status,
      detail: `${group}: ${n === 1 ? '1 hard set' : `${n} hard sets`} against ${band.min} to ${band.max}, ${word}`,
    }
  })
  const trained = rows.filter((r) => r.sets > 0)
  const below = rows.filter((r) => r.status === 'below' && r.min > 0)
  const when = isCurrentWeek ? 'so far this week' : 'that week'
  const takeaway =
    trained.length === 0
      ? unknownSets > 0
        ? 'Your muscle groups appear from your next block.'
        : `No sets logged ${when}.`
      : below.length === 0
        ? `Every muscle group is inside or above its weekly range ${when}.`
        : `${listNames(below.slice(0, 3).map((r) => r.group))} ${below.length > 3 ? 'and more are' : below.length === 1 ? 'is' : 'are'} below the weekly range ${when}.`
  return {
    week,
    rows,
    unknownSets,
    takeaway,
    summary: `Hard sets per muscle group ${when}, against the coach's weekly range. ${rows
      .map((r) => r.detail)
      .join(
        '. ',
      )}.${unknownSets > 0 && trained.length > 0 ? ` ${plural(unknownSets, 'set')} of exercises outside this block are not counted.` : ''}`,
  }
}

// ---------- the workout list and the header ----------

/** An unrated workout can still be rated for 24 hours (the server's window). */
export const canRate = (s: Pick<SessionRow, 'effort' | 'logged_at'>, now: number): boolean =>
  s.effort === null && now - Date.parse(s.logged_at) < DAY_MS && now >= Date.parse(s.logged_at)

/** "November 2026: 8 workout days (2, 4, 6 ...)" for the calendar's text alternative. */
export const monthSummary = (label: string, dayNumbers: readonly number[]): string =>
  dayNumbers.length === 0
    ? `${label}: no workouts.`
    : `${label}: ${plural(dayNumbers.length, 'workout day')}, on the ${dayNumbers.join(', ')}.`

/** The heatmap's text alternative: how many workouts in the window and the busiest month. */
export const heatmapSummary = (days: readonly string[], months = 6): string => {
  if (days.length === 0) return `No workouts in the last ${months} months.`
  const perMonth = new Map<string, number>()
  for (const d of days) perMonth.set(d.slice(0, 7), (perMonth.get(d.slice(0, 7)) ?? 0) + 1)
  const [topMonth = '', topCount = 0] =
    [...perMonth.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0] ?? []
  const month = MONTHS[Number(topMonth.slice(5, 7)) - 1] ?? ''
  return `${plural(days.length, 'workout')} in the last ${months} months, most in ${month} (${topCount}).`
}

/** The word for an effort rating, the same five the rating sheet offers. */
export const effortWord = (effort: number): string =>
  ['Easy', 'Light', 'Moderate', 'Hard', 'Max'][effort - 1] ?? String(effort)

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

/** "Thu 26 Nov" for a `YYYY-MM-DD` date. */
export const longDay = (day: string): string =>
  day === '' ? '' : `${WEEKDAYS[new Date(`${day}T12:00:00Z`).getUTCDay()] ?? ''} ${shortDay(day)}`

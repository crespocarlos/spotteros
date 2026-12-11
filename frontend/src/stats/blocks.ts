// Which block each logged workout belongs to, and what each block adds up to (Progress, "Your workouts").
//
// The app can read only the CURRENT block's schedule (`blocks` is not exposed), so older blocks are
// rebuilt from the sessions themselves. Membership, in order:
//
//   1. `block_id` (written since set logging): sessions with the same id are one block.
//   2. The current schedule: a session without an id is in the current block when its `workout`
//      title is the schedule's title or its day falls between `from_date` and `to_date`.
//   3. A numbered title ("Workout 26": the coach stamps it on every session of a block, N rises by one per
//      block and is never reused) IS the block: a session without an id whose title is `Workout N` joins
//      the one block with that title, however large the gap (a person who paused training for weeks inside
//      a block still has one block). The block is the one with ids that carries the title, else one block
//      per title. Real history showed the cost of splitting on gaps here: "Block 26" appeared twice.
//   4. Everything else (a title that is not `Workout N`, such as "Starter plan", or none: titles that can be
//      reused) is cut on the timeline into runs. A new run starts when the title changes, when two sessions
//      are 10 or more days apart, or, for a session with no title, when 28 days have passed since the run's
//      first session (the length of a block).
//      The weakness is a legacy block whose sessions were all logged under one reusable title for months
//      with no 10-day gap: it stays one long block.
//
// Labels are unique: two groups that would read the same get their date range in the label.
//
// Days are LOCAL (`localDay`), never the UTC prefix of the timestamp. A block found this way is
// `derived`; the app says "estimated" for it (and for a block whose plan is not known).
//
// Planned workouts: the current block knows its plan (non-bonus days of the week times its weeks).
// Any other block estimates it: the median of workouts per week the block had, times its ACTIVE weeks (weeks
// with a workout, at most the block's own weeks (4 to 8), so a paused block does not get an absurd plan), never fewer than done.
import * as plan from '../i18n/en/plan.ts'
import * as progress from '../i18n/en/progress.ts'
import type { Schedule, SessionRow } from '../types.ts'
import { blockLabel } from '../utils/blockLabel.ts'
import { durationStats } from './duration.ts'
import { localDay } from './localDay.ts'
import { shortDay } from './progress.ts'
import { weeklyTarget, weekStart } from './weeks.ts'

/** Sessions this many days apart (or more) are never the same derived block. */
const BLOCK_GAP_DAYS = 10
/** A block lasts about this many days: the window for sessions that carry no title. Kept at 28 (a past block's length is unknown here) so legacy history groups as before. */
const BLOCK_WINDOW_DAYS = 28
const DAY_MS = 86_400_000

const dayNumber = (day: string): number => {
  const [y = 0, m = 1, d = 1] = day.split('-').map(Number)
  return Math.round(Date.UTC(y, m - 1, d) / DAY_MS)
}
const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from)

export interface BlockGroup {
  /** Stable id of the group (`id:7`, `title:Workout 7` or `from:2026-09-01`). */
  key: string
  /** `blocks.id` when the sessions carry it. */
  blockId: number | null
  /** What a person reads: "Block 7", or the stored title when it is not "Workout N", or "Earlier workouts". Unique in a list. */
  label: string
  /** The label already carries the date range (it was needed to tell two blocks apart). */
  labelHasRange: boolean
  /** First and last day shown (`YYYY-MM-DD`): the schedule's dates for the current block, else the sessions'. */
  from: string
  to: string
  /** The block the schedule describes. */
  current: boolean
  /** Rebuilt from titles and dates: no `block_id` on its sessions. */
  derived: boolean
  /** Oldest first. */
  sessions: SessionRow[]
  done: number
  planned: number
  /** `planned` comes from the block's schedule. */
  plannedKnown: boolean
  /** Mean effort of the rated workouts; null when none is rated. */
  effortAvg: number | null
  /** Median minutes of the workouts whose timer counted (not 0, not above 6 hours); null when none did. */
  medianMinutes: number | null
}

interface Draft {
  key: string
  blockId: number | null
  title: string
  current: boolean
  derived: boolean
  sessions: SessionRow[]
}

/** The `workout` of a session, trimmed. */
const titleOf = (s: SessionRow): string => (s.workout ?? '').trim()

/** The label for a block from its stored title. */
const labelFor = (title: string, blockId: number | null): string => {
  if (title !== '') return blockLabel(title)
  return blockId !== null ? plan.blockLabel(blockId) : progress.blocksEarlier
}

const NUMBERED = /^Workout \d+$/
/** A title the coach stamped on one block only: it is the block's identity. */
const isNumbered = (title: string): boolean => NUMBERED.test(title)
/** The fewest (and so the legacy) active weeks a past block's plan estimate may count. */
const MIN_ACTIVE_WEEK_CAP = 4
/** The most: the coach's longest block is 8 weeks. */
const MAX_ACTIVE_WEEK_CAP = 8

/** The weeks a span of days covers (a 28-day block is 4), at least 1. */
const weeksIn = (from: string, to: string): number =>
  Math.max(1, Math.round((daysBetween(from, to) + 1) / 7))

const median = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? 0)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2
}

/** Workouts per week the block had, for each week with any (the weeks are Monday to Sunday). */
const perWeekCounts = (days: string[]): number[] => {
  const counts = new Map<string, number>()
  for (const d of days) counts.set(weekStart(d), (counts.get(weekStart(d)) ?? 0) + 1)
  return [...counts.values()]
}

/** "8 Nov – 5 Dec" (the year is added to each end when the range spans two years). */
export const rangeLabel = (from: string, to: string): string => {
  const years = from.slice(0, 4) !== to.slice(0, 4)
  const one = (d: string): string =>
    years ? progress.dayWithYear(shortDay(d), d.slice(0, 4)) : shortDay(d)
  return from === to ? one(from) : progress.range(one(from), one(to))
}

/** "1 - Upper Body - Chest and Triceps" as "Upper Body – Chest and Triceps": the leading day number is dropped. */
export const workoutTitle = (day: string): string => {
  const stripped = day.replace(/^\s*\d+\s*[-–—.):]\s*/, '').trim()
  return (stripped === '' ? day.trim() : stripped).replace(/\s+-\s+/g, ' – ')
}

/**
 * The blocks of `sessions`, newest first, each with its workouts (oldest first), its range and its numbers.
 * The current block (the schedule's) is always the first entry, even when it has no workout yet.
 */
export const groupSessionsIntoBlocks = (
  sessions: readonly SessionRow[],
  schedule: Pick<Schedule, 'title' | 'from_date' | 'to_date' | 'block_id' | 'days'>,
): BlockGroup[] => {
  const ordered = sessions
    .map((s) => ({ s, day: localDay(s.logged_at) }))
    .filter((x) => x.day !== '')
    .sort((a, b) => Date.parse(a.s.logged_at) - Date.parse(b.s.logged_at) || a.s.id - b.s.id)

  const currentKey =
    schedule.block_id !== undefined ? `id:${schedule.block_id}` : `title:${schedule.title}`
  const drafts = new Map<string, Draft>()
  const draftFor = (key: string, init: Omit<Draft, 'key' | 'sessions'>): Draft => {
    let d = drafts.get(key)
    if (!d) {
      d = { key, sessions: [], ...init }
      drafts.set(key, d)
    }
    return d
  }
  // The current block exists whether or not it has a workout yet.
  draftFor(currentKey, {
    blockId: schedule.block_id ?? null,
    title: schedule.title,
    current: true,
    derived: false,
  })

  // 1. The sessions that carry a block_id.
  const titlesById = new Map<number, Map<string, number>>()
  const rest: typeof ordered = []
  for (const x of ordered) {
    const id = x.s.block_id
    if (id === null || id === undefined) {
      rest.push(x)
      continue
    }
    const key = `id:${id}`
    const d = draftFor(key, { blockId: id, title: '', current: key === currentKey, derived: false })
    d.sessions.push(x.s)
    const titles = titlesById.get(id) ?? new Map<string, number>()
    titles.set(titleOf(x.s), (titles.get(titleOf(x.s)) ?? 0) + 1)
    titlesById.set(id, titles)
  }
  // A block's title is the one most of its sessions carry.
  for (const [id, titles] of titlesById) {
    const top = [...titles.entries()].sort((a, b) => b[1] - a[1])[0]
    const d = drafts.get(`id:${id}`)
    if (d && !d.current) d.title = top?.[0] ?? ''
  }
  // A title that only one block with ids has: a session without an id joins that block.
  const idsByTitle = new Map<string, Set<number>>()
  for (const [id, titles] of titlesById) {
    for (const t of titles.keys()) {
      if (t === '') continue
      idsByTitle.set(t, (idsByTitle.get(t) ?? new Set<number>()).add(id))
    }
  }

  // 2 and 3. Sessions without an id: the current block, a block with that title, or a run.
  const loose: typeof ordered = []
  for (const x of rest) {
    const title = titleOf(x.s)
    const inCurrent =
      (title !== '' && title === schedule.title) ||
      (x.day >= schedule.from_date && x.day <= schedule.to_date)
    if (inCurrent) {
      draftFor(currentKey, {
        blockId: null,
        title: '',
        current: true,
        derived: false,
      }).sessions.push(x.s)
      continue
    }
    const ids = idsByTitle.get(title)
    if (ids && ids.size === 1) {
      const [id] = [...ids]
      drafts.get(`id:${id}`)?.sessions.push(x.s)
      continue
    }
    if (isNumbered(title)) {
      if (ids && ids.size > 1) {
        // The same title on several ids: the block whose sessions are nearest in time.
        const near = (id: number): number =>
          Math.min(
            ...(drafts.get(`id:${id}`)?.sessions ?? []).map((o) =>
              Math.abs(daysBetween(localDay(o.logged_at), x.day)),
            ),
          )
        const best = [...ids].sort((a, b) => near(a) - near(b) || a - b)[0]
        drafts.get(`id:${best}`)?.sessions.push(x.s)
      } else {
        draftFor(`title:${title}`, {
          blockId: null,
          title,
          current: false,
          derived: true,
        }).sessions.push(x.s)
      }
      continue
    }
    loose.push(x)
  }

  // 4. Runs on the timeline.
  interface Run {
    title: string
    start: string
    last: string
    items: SessionRow[]
  }
  const runs: Run[] = []
  for (const x of loose) {
    const title = titleOf(x.s)
    const r = runs[runs.length - 1]
    const splits =
      r === undefined ||
      title !== r.title ||
      daysBetween(r.last, x.day) >= BLOCK_GAP_DAYS ||
      (title === '' && daysBetween(r.start, x.day) >= BLOCK_WINDOW_DAYS)
    if (splits) runs.push({ title, start: x.day, last: x.day, items: [x.s] })
    else {
      r.last = x.day
      r.items.push(x.s)
    }
  }
  for (const r of runs) {
    draftFor(`from:${r.start}`, {
      blockId: null,
      title: r.title,
      current: false,
      derived: true,
    }).sessions.push(...r.items)
  }

  const groups = [...drafts.values()].map((d): BlockGroup => {
    const items = [...d.sessions].sort(
      (a, b) => Date.parse(a.logged_at) - Date.parse(b.logged_at) || a.id - b.id,
    )
    const days = items.map((s) => localDay(s.logged_at))
    const from = d.current ? schedule.from_date : (days[0] ?? '')
    const to = d.current ? schedule.to_date : (days[days.length - 1] ?? '')
    const done = items.length
    let planned: number
    if (d.current) {
      planned = weeklyTarget(schedule) * weeksIn(schedule.from_date, schedule.to_date)
    } else {
      const counts = perWeekCounts(days)
      // Capped by the block's own span: 4 for 31 days or fewer (the legacy numbers), up to 8 for a longer block.
      const cap = Math.max(MIN_ACTIVE_WEEK_CAP, Math.min(MAX_ACTIVE_WEEK_CAP, weeksIn(from, to)))
      const active = Math.min(cap, Math.max(1, counts.length))
      planned = Math.max(done, Math.round(median(counts) * active))
    }
    const rated = items.map((s) => s.effort).filter((e): e is number => e !== null)
    const stats = durationStats(items.map((s) => s.duration_seconds))
    return {
      key: d.key,
      blockId: d.blockId,
      label: labelFor(d.title, d.blockId),
      labelHasRange: false,
      from,
      to,
      current: d.current,
      derived: d.derived,
      sessions: items,
      done,
      planned,
      plannedKnown: d.current,
      effortAvg: rated.length === 0 ? null : rated.reduce((a, b) => a + b, 0) / rated.length,
      medianMinutes: stats.medianMinutes,
    }
  })
  const sorted = groups
    .filter((g) => g.current || g.done > 0)
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        b.to.localeCompare(a.to) ||
        b.from.localeCompare(a.from),
    )
  return uniqueLabels(sorted)
}

/** Two groups never share a label: a repeated one gets its range, and a number if even that repeats. */
const uniqueLabels = (groups: BlockGroup[]): BlockGroup[] => {
  const count = new Map<string, number>()
  for (const g of groups) count.set(g.label, (count.get(g.label) ?? 0) + 1)
  const seen = new Set<string>()
  return groups.map((g) => {
    let label = g.label
    let labelHasRange = false
    if ((count.get(g.label) ?? 0) > 1) {
      label = progress.blockWithRange(g.label, rangeLabel(g.from, g.to))
      labelHasRange = true
    }
    const base = label
    for (let n = 2; seen.has(label); n += 1) label = progress.blockDuplicate(base, n)
    seen.add(label)
    return { ...g, label, labelHasRange }
  })
}

/** The workouts of one block listed before "Show N more". */
export const FIRST_WORKOUTS = 8

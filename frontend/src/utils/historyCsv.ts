// A person's history as a CSV file: one row per logged set, made in the browser from the sessions and sets the
// person can read (Settings, "Export my data"). Weights are stored in kilograms; the file has the kilograms and
// the same weight in pounds, so it opens the same in either unit.
import { localDay } from '../stats/localDay.ts'
import type { SessionRow, SetRow } from '../types.ts'
import { displayWeight } from './units.ts'

const HEADER = [
  'date',
  'block',
  'workout',
  'exercise',
  'exercise_id',
  'set',
  'weight_kg',
  'weight_lb',
  'reps',
  'seconds',
  'rpe',
  'effort',
]

/** A spreadsheet runs a cell that starts with one of these as a formula: such a text cell gets a leading quote. */
const FORMULA_START = /^[=+\-@\t\r]/
const NEEDS_QUOTES = /[",\r\n]/

/** "flat-barbell-bench-press" as "Flat barbell bench press": the bank id carries the name. */
const nameOf = (key: string): string => {
  const words = key.replace(/-/g, ' ').trim()
  return words === '' ? key : words.charAt(0).toUpperCase() + words.slice(1)
}

const text = (value: string): string => {
  const safe = FORMULA_START.test(value) ? `'${value}` : value
  return NEEDS_QUOTES.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
}

const num = (value: number | null | undefined): string =>
  value === null || value === undefined ? '' : String(value)

type CsvSession = Pick<SessionRow, 'id' | 'workout' | 'day' | 'logged_at' | 'effort'>

/**
 * The CSV text (CRLF line ends, a header row): sets in session order (oldest first), then exercise and set
 * number. A set whose session is not in `sessions` is left out. `date` is the person's local day.
 */
export const historyCsv = (
  sessions: readonly CsvSession[],
  sets: readonly SetRow[],
  tz?: string,
): string => {
  const byId = new Map(sessions.map((s) => [s.id, s]))
  const order = new Map(
    [...sessions]
      .sort((a, b) => a.logged_at.localeCompare(b.logged_at) || a.id - b.id)
      .map((s, i) => [s.id, i]),
  )
  const rows = sets
    .filter((s) => byId.has(s.session_id))
    .sort(
      (a, b) =>
        (order.get(a.session_id) ?? 0) - (order.get(b.session_id) ?? 0) ||
        a.exercise_key.localeCompare(b.exercise_key) ||
        a.set_index - b.set_index,
    )
    .map((set) => {
      const s = byId.get(set.session_id) as CsvSession
      return [
        localDay(s.logged_at, tz),
        text(s.workout),
        text(s.day),
        text(nameOf(set.exercise_key)),
        text(set.exercise_key),
        String(set.set_index),
        num(set.weight_kg),
        num(displayWeight(set.weight_kg, 'lb')),
        num(set.reps),
        num(set.seconds),
        num(set.rpe),
        num(s.effort),
      ].join(',')
    })
  return `${[HEADER.join(','), ...rows].join('\r\n')}\r\n`
}

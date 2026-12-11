// The prescription of an exercise, "4 / 6 to 8", read into numbers until the schedule carries them
// as fields. Shapes the coach writes (`coach/run/schedule.ts`, `formatPrescription`) and older
// blocks hold:
//   "4 / 8"                          sets and reps
//   "4 / 6 to 8"                     sets and a rep range
//   "3 / 12 back and forth"          sets, reps and free text (a note)
//   "3 / 20 seconds each side"       sets, a duration and free text (a note): 3 × 20 s, "each side"
// A count followed by a time unit (s, sec, seconds, min, minutes) is a duration, not repetitions.
// Anything else does not parse and the caller shows the raw string.
import * as workout from '../i18n/en/workout.ts'
import { parseRestSeconds } from './parseRestSeconds.ts'

export interface Prescription {
  sets: number
  reps?: number
  repsMin?: number
  repsMax?: number
  /** The count is a duration ("20 seconds"), not repetitions. */
  unit?: 'seconds' | 'minutes'
  /** Free text that followed the numbers ("back and forth"). */
  note?: string
}

const UNIT = /^(?:(s|secs?|seconds?)|(mins?|minutes?))\b\.?\s*(.*)$/i

const NUMBERS = /^(\d{1,2})\s*(?:\/|x|×)\s*(?:(\d{1,3})(?:\s*(?:to|-|–|—)\s*(\d{1,3}))?)?\s*(.*)$/i

/** The prescription as numbers and a note; null when the string is not one of the known shapes. */
export const parsePrescription = (text: string): Prescription | null => {
  const m = NUMBERS.exec(text.trim())
  if (!m) return null
  const sets = Number(m[1])
  const first = m[2] === undefined ? undefined : Number(m[2])
  const second = m[3] === undefined ? undefined : Number(m[3])
  let note = (m[4] ?? '').trim()
  let unit: Prescription['unit']
  const u = first === undefined ? null : UNIT.exec(note)
  if (u) {
    unit = u[1] ? 'seconds' : 'minutes'
    note = (u[3] ?? '').trim()
  }
  // "3 /" with nothing after it is not a prescription.
  if (first === undefined && note === '') return null
  if (sets < 1) return null
  const out: Prescription = { sets }
  if (first !== undefined && second !== undefined && second !== first) {
    out.repsMin = Math.min(first, second)
    out.repsMax = Math.max(first, second)
  } else if (first !== undefined) {
    out.reps = first
  }
  if (unit) out.unit = unit
  if (note) out.note = note
  return out
}

/** "4 × 6–8": the label shown at 18 px; the raw string when it does not parse. */
export const prescriptionLabel = (text: string): string => {
  const p = parsePrescription(text)
  if (!p) return text
  const short =
    p.unit === 'seconds'
      ? workout.prescriptionSeconds
      : p.unit === 'minutes'
        ? workout.prescriptionMinutes
        : ''
  if (p.reps !== undefined) return `${p.sets} × ${p.reps}${short}`
  if (p.repsMin !== undefined && p.repsMax !== undefined)
    return `${p.sets} × ${p.repsMin}–${p.repsMax}${short}`
  return workout.prescriptionSets(p.sets)
}

/** The same in words for a screen reader ("4 sets of 6 to 8 reps"); empty when it does not parse. */
export const prescriptionSpoken = (text: string): string => {
  const p = parsePrescription(text)
  if (!p) return ''
  const sets = workout.prescriptionSetsSpoken(p.sets)
  const noun =
    p.unit === 'seconds'
      ? workout.prescriptionSecondWord
      : p.unit === 'minutes'
        ? workout.prescriptionMinuteWord
        : workout.prescriptionRepWord
  if (p.reps !== undefined) return workout.prescriptionSpoken(sets, p.reps, noun(p.reps))
  if (p.repsMin !== undefined)
    return workout.prescriptionSpokenRange(sets, p.repsMin, p.repsMax, noun(2))
  return sets
}

/** The note that follows the numbers, or null (also null when the string does not parse). */
export const prescriptionNote = (text: string): string | null =>
  parsePrescription(text)?.note ?? null

/** "90 s", "2 min", "1 min 30 s"; the raw text when it is not a duration. */
export const restLabel = (rest: string): string => {
  const seconds = parseRestSeconds(rest)
  if (seconds === null) return rest
  if (seconds < 120) return workout.prescriptionRestSeconds(seconds)
  const min = Math.floor(seconds / 60)
  const left = seconds % 60
  return left === 0
    ? workout.prescriptionRestMinutes(min)
    : workout.prescriptionRestMinutesSeconds(min, left)
}

/** Seconds of work in one set, as the coach assumes when it budgets a session. */
const WORK_SECONDS = 40
/** Setting up and moving between exercises, per exercise. */
const SETUP_SECONDS = 60
const DEFAULT_SETS = 3
const DEFAULT_REST_SECONDS = 60

/**
 * Minutes a workout takes: per exercise `sets x (40 s of work + rest) + 60 s`. The coach uses 30 s
 * of work for isolation and core slots, but the schedule does not carry roles, so every exercise
 * counts 40 s: this is an upper bound of the coach's estimate. A prescription or rest that cannot be read counts as 3 sets and
 * 60 s of rest. Rounded up to 5 minutes, because it is an estimate.
 */
export const estimateMinutes = (
  exercises: readonly { prescription: string; rest: string }[],
): number => {
  let seconds = 0
  for (const e of exercises) {
    const sets = parsePrescription(e.prescription)?.sets ?? DEFAULT_SETS
    const rest = parseRestSeconds(e.rest) ?? DEFAULT_REST_SECONDS
    seconds += sets * (WORK_SECONDS + rest) + SETUP_SECONDS
  }
  return Math.max(5, Math.ceil(seconds / 60 / 5) * 5)
}

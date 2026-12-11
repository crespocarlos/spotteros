// The numbers of set logging, pure: bounds, steps, defaults and the payload. The server checks the
// same bounds (`session_sets`), so a value outside them can never be sent. An exercise is logged in
// one of three ways (`LoggingKind`): weight and reps, reps only (bodyweight) or seconds (a hold).
import { type LoggingKind, loggingKind } from '../../../lib/logging/kind.ts'
import * as workout from '../i18n/en/workout.ts'
import { formatList, formatNumber } from '../i18n/format.ts'
import type { Exercise, SetInput, SetRow } from '../types.ts'
import { parsePrescription } from './prescription.ts'
import type { LoadSuggestion } from './progression.ts'
import { displayWeight, formatWeight, PLATE_STEP, unitName, type WeightUnit } from './units.ts'

export const WEIGHT_MIN = 0
export const WEIGHT_MAX = 1000
const WEIGHT_STEP = PLATE_STEP.kg
/** The pound stepper moves 5 lb (the smallest common pair of plates), on the 5 lb grid. */
const WEIGHT_STEP_LB = PLATE_STEP.lb
const WEIGHT_MAX_LB = displayWeight(WEIGHT_MAX, 'lb')
export const REPS_MIN = 0
export const REPS_MAX = 100
export const SECONDS_MIN = 0
export const SECONDS_MAX = 3600
const SECONDS_STEP = 5
/** A hold starts here when neither history nor the prescription names a duration. */
const DEFAULT_SECONDS = 30
/** More sets than this in one exercise are not shown (the server allows 50 per exercise). */
export const MAX_SETS = 20

/**
 * One set as the person entered it; `done` is the confirmed state. A timed set has `seconds` (and
 * no reps); a bodyweight set has weight 0. In the controls' entry `weighted` says a bodyweight
 * exercise is being done with added weight.
 */
export interface SetEntry {
  weight: number
  reps: number
  seconds?: number
  weighted?: boolean
  done: boolean
}

/** An exercise's sets by index; a hole (null) is a set nobody touched yet. */
export type SetsRow = readonly (SetEntry | null)[]

export const clampWeight = (n: number): number =>
  Number.isFinite(n) ? Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, Math.round(n * 100) / 100)) : 0

export const clampReps = (n: number): number =>
  Number.isFinite(n) ? Math.min(REPS_MAX, Math.max(REPS_MIN, Math.round(n))) : 0

export const clampSeconds = (n: number): number =>
  Number.isFinite(n) ? Math.min(SECONDS_MAX, Math.max(SECONDS_MIN, Math.round(n))) : 0

export const stepWeight = (weight: number, direction: 1 | -1): number =>
  clampWeight(weight + direction * WEIGHT_STEP)

/** The weight stepper in the person's unit: its top, its step and its clamp, all in that unit. */
export interface WeightStepper {
  max: number
  step: (value: number, direction: 1 | -1) => number
  clamp: (value: number) => number
}

const clampPounds = (n: number): number =>
  Number.isFinite(n) ? Math.min(WEIGHT_MAX_LB, Math.max(WEIGHT_MIN, Math.round(n * 10) / 10)) : 0

/**
 * Kilograms move 2.5 kg from where they are. Pounds move to the next 5 lb mark, so a weight converted from
 * kilograms (60 kg is 132.3 lb) steps to 135 or 130 and stays on plate numbers from there.
 */
export const weightStepper = (unit: WeightUnit): WeightStepper =>
  unit === 'kg'
    ? { max: WEIGHT_MAX, step: stepWeight, clamp: clampWeight }
    : {
        max: WEIGHT_MAX_LB,
        clamp: clampPounds,
        step: (value, direction) => {
          const marks = value / WEIGHT_STEP_LB
          const from = direction > 0 ? Math.floor(marks + 1e-9) : Math.ceil(marks - 1e-9)
          return clampPounds((from + direction) * WEIGHT_STEP_LB)
        },
      }

export const stepReps = (reps: number, direction: 1 | -1): number => clampReps(reps + direction)

export const stepSeconds = (seconds: number, direction: 1 | -1): number =>
  clampSeconds(seconds + direction * SECONDS_STEP)

/** How many sets the exercise has: the coach's number, else the prescription's, else 3. */
export const setCount = (exercise: Exercise): number => {
  const n = exercise.sets ?? parsePrescription(exercise.prescription)?.sets ?? 3
  return Math.min(MAX_SETS, Math.max(1, Math.round(n)))
}

/**
 * How the exercise is logged: the kind the coach wrote, else the shared rule applied to what an
 * older block holds (its id and prescription; its equipment is not known, so it is never guessed
 * bodyweight from that). Last time's sets can only refine it: sets that all had seconds make it a
 * hold, sets that all had 0 kg make it bodyweight.
 */
export const effectiveKind = (
  exercise: Exercise,
  last: readonly SetRow[] | undefined,
): LoggingKind => {
  const base =
    exercise.logging ?? loggingKind({ id: exercise.id, prescription: exercise.prescription })
  if (last && last.length > 0) {
    if (last.every((s) => s.seconds !== null && s.seconds !== undefined)) return 'time'
    if (base === 'weight_reps' && last.every((s) => s.weight_kg === 0 && s.reps !== null))
      return 'reps'
  }
  return base
}

/** "6–8 reps" (or "8 reps", "20 s"); empty when the exercise gives no target in the unit it is logged in. */
export const targetLabel = (exercise: Exercise, kind: LoggingKind = 'weight_reps'): string => {
  const p = parsePrescription(exercise.prescription)
  const timed = p?.unit === 'seconds' || p?.unit === 'minutes'
  if (kind === 'time' && !timed) return ''
  const min = exercise.rep_min ?? p?.repsMin ?? p?.reps
  const max = exercise.rep_max ?? p?.repsMax ?? p?.reps
  if (min === undefined || max === undefined) return ''
  const unit =
    p?.unit === 'seconds'
      ? workout.controlTargetSeconds
      : p?.unit === 'minutes'
        ? workout.controlTargetMinutes
        : workout.controlTargetReps
  return min === max ? `${min} ${unit}` : `${min}–${max} ${unit}`
}

/** The top of the rep target: what the reps start at when there is no history. */
const targetRepsMax = (exercise: Exercise): number => {
  const p = parsePrescription(exercise.prescription)
  return clampReps(exercise.rep_max ?? p?.repsMax ?? p?.reps ?? exercise.rep_min ?? p?.repsMin ?? 0)
}

/** The duration the prescription names ("3 / 20 seconds": 20), else 30 s. */
const targetSeconds = (exercise: Exercise): number => {
  const p = parsePrescription(exercise.prescription)
  const n = p?.repsMax ?? p?.reps
  if (n === undefined || !p?.unit) return DEFAULT_SECONDS
  return clampSeconds(p.unit === 'minutes' ? n * 60 : n)
}

/** What the controls hold: weight and reps, seconds for a hold, and whether a bodyweight exercise is weighted. */
export interface Control {
  weight: number
  reps: number
  seconds: number
  weighted: boolean
}

const mostCommon = <T>(items: readonly T[], key: (item: T) => string): T | undefined => {
  const counts = new Map<string, { item: T; n: number }>()
  for (const item of items) {
    const k = key(item)
    const found = counts.get(k)
    if (found) found.n += 1
    else counts.set(k, { item, n: 1 })
  }
  let best: { item: T; n: number } | undefined
  for (const c of counts.values()) if (!best || c.n > best.n) best = c
  return best?.item
}

/**
 * What the controls of an exercise start at: the weight and reps (or seconds) seen most often in
 * last time's sets, the first of them on a tie. With no history the weight is empty (0) and the
 * reps start at the top of the target, a hold at the prescribed duration (30 s without one). For
 * weight and reps, a suggestion (`utils/progression.ts`) replaces last time's weight and reps with
 * its own, so the pill shows the reps its reason aims for.
 */
export const controlDefault = (
  exercise: Exercise,
  last: readonly SetRow[] | undefined,
  kind: LoggingKind = effectiveKind(exercise, last),
  suggestion?: LoadSuggestion,
): Control => {
  const fresh: Control = {
    weight: 0,
    reps: targetRepsMax(exercise),
    seconds: targetSeconds(exercise),
    weighted: false,
  }
  if (!last || last.length === 0) return fresh
  if (kind === 'time') {
    const best = mostCommon(last, (s) => String(s.seconds))
    return { ...fresh, seconds: clampSeconds(best?.seconds ?? fresh.seconds) }
  }
  const best = mostCommon(last, (s) => `${s.weight_kg}|${s.reps}`)
  if (!best) return fresh
  if (kind === 'weight_reps' && suggestion) {
    const weight = clampWeight(suggestion.weightKg)
    return { ...fresh, weight, reps: clampReps(suggestion.reps), weighted: weight > 0 }
  }
  return {
    ...fresh,
    weight: clampWeight(best.weight_kg),
    reps: best.reps === null ? fresh.reps : clampReps(best.reps),
    weighted: best.weight_kg > 0,
  }
}

/** The numbers a confirmed set takes from the controls, by kind. */
export const entryFrom = (kind: LoggingKind, ctl: Control): SetEntry => {
  if (kind === 'time') return { weight: 0, reps: 0, seconds: clampSeconds(ctl.seconds), done: true }
  const weighted = kind === 'weight_reps' || ctl.weighted
  return { weight: weighted ? clampWeight(ctl.weight) : 0, reps: clampReps(ctl.reps), done: true }
}

/**
 * The short text of the value pill that opens the editor, in the person's unit: "60 kg × 8" (or
 * "132.3 lb × 8"), "12 reps", "Add kg · 8 reps", "45 s". The control holds kilograms.
 */
export const chipLabel = (kind: LoggingKind, ctl: Control, unit: WeightUnit = 'kg'): string => {
  if (kind === 'time') return workout.seconds(ctl.seconds)
  const load = workout.weightTimesReps(formatWeight(ctl.weight, unit), `${ctl.reps}`)
  if (kind === 'reps') return ctl.weighted && ctl.weight > 0 ? load : workout.controlReps(ctl.reps)
  return ctl.weight === 0 ? workout.controlAddWeight(unit, ctl.reps) : load
}

/** The same for a screen reader, as part of a button name: "60 kilograms, 8 reps". */
export const spokenControl = (kind: LoggingKind, ctl: Control, unit: WeightUnit = 'kg'): string => {
  if (kind === 'time') return workout.controlSecondsSpoken(ctl.seconds)
  if (kind === 'reps' && !(ctl.weighted && ctl.weight > 0)) return workout.controlReps(ctl.reps)
  const weight =
    ctl.weight === 0
      ? workout.controlBodyweight
      : `${formatNumber(displayWeight(ctl.weight, unit))} ${unitName(unit)}`
  return workout.controlWeightSpoken(weight, ctl.reps)
}

/** Last time as one line: "60 kg × 8, 8, 7; 55 kg × 6", "12, 10, 9 reps" or "45 s, 40 s". */
export const lastSummary = (
  last: readonly SetRow[] | undefined,
  kind: LoggingKind = 'weight_reps',
  unit: WeightUnit = 'kg',
): string => {
  if (!last || last.length === 0) return ''
  const reps = (rows: readonly number[]): string => formatList(rows.map(String))
  if (kind === 'time') return formatList(last.map((s) => workout.seconds(s.seconds ?? 0)))
  if (kind === 'reps' && last.every((s) => s.weight_kg === 0)) {
    return workout.controlLastReps(reps(last.map((s) => s.reps ?? 0)))
  }
  // Grouped by the weight as shown: two sets that read the same in the person's unit are one group.
  const groups: { weight: number; reps: number[] }[] = []
  for (const s of last) {
    const g = groups[groups.length - 1]
    const shown = displayWeight(s.weight_kg, unit)
    if (g && g.weight === shown) g.reps.push(s.reps ?? 0)
    else groups.push({ weight: shown, reps: [s.reps ?? 0] })
  }
  return groups
    .map((g) =>
      workout.weightTimesReps(
        g.weight === 0 ? workout.controlLastBodyweight : `${formatNumber(g.weight)} ${unit}`,
        reps(g.reps),
      ),
    )
    .join(workout.controlLastGroupSeparator)
}

/**
 * Sets are confirmed in order, so the confirmed ones are a prefix. A draft with a hole (set k+1
 * confirmed, set k not) keeps every confirmed set and moves them to the front in their order; a
 * clean row comes back unchanged (the same array).
 */
export const packConfirmed = (row: SetsRow): SetsRow => {
  const firstOpen = row.findIndex((e) => e?.done !== true)
  if (firstOpen < 0 || !row.slice(firstOpen).some((e) => e?.done)) return row
  return row.filter((e): e is SetEntry => e?.done === true)
}

/** The draft key of an exercise's weight and reps controls (a one-entry row beside its sets). */
export const controlKey = (rowKey: string): string => `${rowKey}::ctl`

/** The most sets one exercise can send: the server's cap per exercise key. */
const MAX_SENT_SETS = 50

/** One exercise of the workout and the sets drafted for it. */
export interface DraftedExercise {
  key: string
  row: SetsRow
}

/**
 * The confirmed sets of a workout as `log_session` takes them. Exercises that share a key are merged
 * into one list and numbered 1..n per key, so a repeated key never collides on the server.
 */
export const payloadSets = (items: readonly DraftedExercise[]): SetInput[] => {
  const byKey = new Map<string, SetEntry[]>()
  for (const { key, row } of items) {
    if (!key) continue
    const list = byKey.get(key) ?? []
    for (const entry of row) if (entry?.done) list.push(entry)
    byKey.set(key, list)
  }
  return [...byKey].flatMap(([key, list]) =>
    list.slice(0, MAX_SENT_SETS).map(
      (entry, i): SetInput =>
        entry.seconds !== undefined
          ? {
              exercise_key: key,
              set_index: i + 1,
              weight_kg: 0,
              reps: null,
              seconds: clampSeconds(entry.seconds),
            }
          : {
              exercise_key: key,
              set_index: i + 1,
              weight_kg: clampWeight(entry.weight),
              reps: clampReps(entry.reps),
            },
    ),
  )
}

/** Keys of the exercises that have at least one confirmed set. */
export const keysWithSets = (items: readonly DraftedExercise[]): Set<string> =>
  new Set(items.filter(({ key, row }) => key && row.some((e) => e?.done)).map((i) => i.key))

/** Every set of the exercise is confirmed. */
export const allDone = (row: SetsRow, count: number): boolean =>
  count > 0 && Array.from({ length: count }, (_, i) => row[i]?.done === true).every(Boolean)

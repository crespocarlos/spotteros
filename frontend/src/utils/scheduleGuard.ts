import { array, looseObject, safeParse, string, unknown } from 'valibot'
import { SCHEDULE_VERSION } from '../../../lib/schedule/version.ts'
import type { Schedule } from '../types.ts'

// The shape of `schedules.content`. Only what the app cannot draw without is required: a title, a
// list of days, each day's list of exercises and each exercise's name. Everything else is optional
// and tolerated: a missing `rest` or `prescription` gets an empty default, and any other field of
// the wrong type is dropped (with one console warning), so a block saved by an older writer never
// locks a person out. Unknown keys are kept. A block from a newer writer (`schema_version`) is refused.
const required = looseObject({
  title: string(),
  days: array(looseObject({ exercises: array(looseObject({ name: string() })) })),
  // Declared so the schema reads like the type; their shape is repaired below.
  from_date: unknown(),
  to_date: unknown(),
})

type Rec = Record<string, unknown>
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v)

/** `tooNew`: the schedule declares a `schema_version` above `SCHEDULE_VERSION`, so this app is older than its data. */
export type ParsedSchedule =
  | { ok: true; schedule: Schedule }
  | { ok: false; message: string; tooNew?: true }

const warned = new Set<string>()
const warnOnce = (what: string): void => {
  if (warned.has(what)) return
  warned.add(what)
  console.warn(`The saved schedule was repaired: ${what}`)
}

/** Drop `key` of `obj` when it is present but not accepted by `ok` (null is kept: older writers used it); tell `repairs`. */
const keep = (obj: Rec, key: string, ok: (v: unknown) => boolean, repairs: string[]): void => {
  const v = obj[key]
  if (v === undefined || v === null) return
  if (!ok(v)) {
    delete obj[key]
    repairs.push(key)
  }
}

const isText = (v: unknown): boolean => typeof v === 'string'
const isNumber = (v: unknown): boolean => typeof v === 'number' && Number.isFinite(v)
const isTextList = (v: unknown): boolean =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')
const isAdaptations = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every((a) => isRec(a) && typeof a.code === 'string' && typeof a.text === 'string')
/** A sanity bound on a week number, not the block length (the coach sets that; the schedule's own dates say it). */
const MAX_WEEK_NUMBER = 52
const isWeeks = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every((w) => Number.isInteger(w) && (w as number) >= 1 && (w as number) <= MAX_WEEK_NUMBER)
const isMultiplier = (v: unknown): boolean => isNumber(v) && (v as number) > 0
/** Every entry whole, or the plan is dropped: a block without one shows the saved prescription. */
const isWeekPlan = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.every(
    (w) =>
      isRec(w) &&
      isWeeks([w.week]) &&
      (w.kind === 'build' || w.kind === 'deload') &&
      isMultiplier(w.sets_multiplier) &&
      isMultiplier(w.load_multiplier),
  )

function repairExercise(ex: Rec, repairs: string[]): Rec {
  const out: Rec = { ...ex }
  for (const key of ['prescription', 'rest']) {
    if (!isText(out[key])) {
      if (out[key] !== undefined && out[key] !== null) repairs.push(key)
      out[key] = ''
    }
  }
  for (const key of ['machine', 'cues', 'youtube_url', 'id']) keep(out, key, isText, repairs)
  for (const key of ['sets', 'rep_min', 'rep_max', 'rest_s']) keep(out, key, isNumber, repairs)
  keep(out, 'logging', (v) => v === 'weight_reps' || v === 'reps' || v === 'time', repairs)
  for (const key of ['muscle_groups', 'secondary_muscles']) keep(out, key, isTextList, repairs)
  return out
}

function repairDay(day: Rec, index: number, repairs: string[]): Rec {
  const out: Rec = { ...day }
  if (!isText(out.title)) {
    out.title = `Day ${index + 1}`
    repairs.push('title')
  }
  keep(out, 'coach_brief', isText, repairs)
  keep(out, 'estimated_minutes', isNumber, repairs)
  out.exercises = (out.exercises as Rec[]).map((e) => repairExercise(e, repairs))
  return out
}

/**
 * Check a parsed `schedules.content` against the shape the app reads. A value without the required
 * parts gives a message; one with only optional parts missing or malformed comes back repaired.
 * The version is read first, the one place a newer shape is refused: a version above
 * `SCHEDULE_VERSION` is `tooNew` whatever its fields, since a newer writer may have changed them. A
 * missing version is 0 (the legacy shape, read as before); one that is not a whole number is dropped.
 */
export function parseSchedule(value: unknown): ParsedSchedule {
  const version = isRec(value) ? value.schema_version : undefined
  if (Number.isInteger(version) && (version as number) > SCHEDULE_VERSION) {
    return {
      ok: false,
      tooNew: true,
      message: `the saved schedule is version ${version}; this app reads up to ${SCHEDULE_VERSION}`,
    }
  }
  const res = safeParse(required, value)
  if (!res.success) {
    const issue = res.issues[0]
    const path = issue?.path?.map((p) => String(p.key)).join('.') ?? ''
    return {
      ok: false,
      message: `the saved schedule is not valid${path ? ` at ${path}` : ''}: ${issue?.message ?? 'unexpected shape'}`,
    }
  }
  const repairs: string[] = []
  const out: Rec = { ...(value as Rec) }
  for (const key of ['from_date', 'to_date']) {
    if (!isText(out[key])) {
      out[key] = ''
      repairs.push(key)
    }
  }
  keep(out, 'coach_note', isText, repairs)
  keep(out, 'block_id', isNumber, repairs)
  keep(out, 'adaptations', isAdaptations, repairs)
  keep(out, 'deload_weeks', isWeeks, repairs)
  keep(out, 'week_plan', isWeekPlan, repairs)
  // Its fields are read one by one where it is shown (BlockRequestSheet), so only its kind is checked here.
  keep(out, 'inputs', isRec, repairs)
  keep(out, 'language', isText, repairs)
  keep(out, 'schema_version', (v) => Number.isInteger(v) && (v as number) >= 0, repairs)
  out.days = (out.days as Rec[]).map((d, i) => repairDay(d, i, repairs))
  if (repairs.length > 0) warnOnce([...new Set(repairs)].sort().join(', '))
  return { ok: true, schedule: out as unknown as Schedule }
}

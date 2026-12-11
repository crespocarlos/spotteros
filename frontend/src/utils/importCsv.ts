// Reads the CSV export of another training app into past workouts for `import_sessions`
// (db/migrations/021_import_sessions.sql). Pure: no network, no storage; the caller passes the bank's name map.
//
// The two formats, as their exports and the import tools written against them document them. They could not be
// checked against a live export here, so the parser keys on the header row and refuses any other:
//   Strong (strong.app, Settings > Export data): one row per set,
//     Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE
//     Date "2024-03-01 08:00:00" (local time), Duration "1h 5m", Set Order a number or a letter for a warm-up
//     ("W") or another kind of row; Weight is in the unit the app was set to, which the file does not say.
//   Hevy (hevy.com, Settings > Export & import data > Export workouts): one row per set,
//     title,start_time,end_time,description,exercise_title,superset_id,exercise_notes,set_index,set_type,
//     weight_lbs|weight_kg,reps,distance_miles|distance_km,duration_seconds,rpe
//     start_time "1 Mar 2024, 08:00" (local time), set_type normal, warmup, dropset or failure.
// A set becomes the app's logging kinds (lib/logging/kind.ts): seconds and no reps is a hold (`time`), reps with
// no weight is bodyweight (`reps`, weight 0), else weight and reps. Warm-ups and rows with neither reps nor
// seconds (cardio distance) are left out and counted.
// Both write local times with no zone: they are read in the person's stored zone (the one `localDay` uses), so a
// workout lands on the same day in the app as in the file. The client id hashes the time as written.
import { type WallTime, wallTimeInstant } from '../stats/zoneTime.ts'
import { normalizeName } from './exerciseKeys.ts'
import { kgFrom, type WeightUnit } from './units.ts'

export type ImportSource = 'strong' | 'hevy'

/** One set as `import_sessions` takes it. */
interface ImportSet {
  exercise_key: string
  set_index: number
  weight_kg: number
  reps: number | null
  seconds: number | null
  rpe: number | null
}

/** One past workout, as `import_sessions` takes it (less the client id, which `importClientId` derives). */
export interface ImportSession {
  /** The source's identity of the workout: its start time and name as written in the file. */
  sourceKey: string
  day: string
  started_at: string
  logged_at: string
  duration_seconds: number
  exercises_done: string[]
  sets: ImportSet[]
}

export interface ImportPreview {
  source: ImportSource
  /** The file names its unit (Hevy's weight column); otherwise the caller's `unit` was used. */
  unitInFile: WeightUnit | null
  sessions: ImportSession[]
  setCount: number
  /** Exercise names with no bank id, with how many sets of each were left out; most sets first. */
  unmatched: { name: string; sets: number }[]
  warmups: number
  /** Rows left out for another reason: no reps or seconds, a value out of range, a date that does not read. */
  otherSkipped: number
}

export type ImportParse = { ok: true; preview: ImportPreview } | { ok: false; error: string }

export interface ImportOptions {
  /** The unit of a file that does not say (Strong). */
  unit: WeightUnit
  /** Normalized name (`normalizeName`) to bank id: `generated/exercise-ids.json`. */
  ids: Readonly<Record<string, string>>
  /** Workouts after this instant are left out (the server refuses them). */
  now: Date
  /** The zone the file's local times are read in: the person's stored zone (`dayZone()`); undefined is the device's. */
  tz: string | undefined
}

/** The title of every imported session's block, by source. */
export const IMPORT_BLOCK_TITLE: Record<ImportSource, string> = {
  strong: 'Imported from Strong',
  hevy: 'Imported from Hevy',
}

const UNKNOWN_HEADER =
  'This file is not a Strong or Hevy export. Export your workouts as CSV from Strong or Hevy and choose that file.'
const EMPTY_FILE = 'This file has no workouts in it.'
const MAX_REPS = 100
const MAX_SECONDS = 3600
const MAX_KG = 1000
const MAX_SET_INDEX = 50
const MAX_SETS_PER_SESSION = 400
const MAX_DAY_LENGTH = 200
/** The server refuses anything earlier (021_import_sessions.sql). */
const MIN_INSTANT = Date.parse('2000-01-01T00:00:00Z')
const FALLBACK_DAY = 'Imported workout'
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const ISO_WALL = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/
const HEVY_WALL = /^(\d{1,2}) ([A-Za-z]{3})[a-z]* (\d{4}),? (\d{1,2}):(\d\d)/
const STRONG_DURATION = /^(?:(\d+)h)?\s*(?:(\d+)m(?:in)?)?\s*(?:(\d+)s)?$/

/**
 * The cells of a CSV text: RFC 4180 quotes (a quoted cell may hold the separator, a doubled quote or a line
 * break), CRLF or LF line ends, a leading byte order mark. The separator is a comma, or a semicolon when the
 * first line has more of them (a spreadsheet saved in a locale with decimal commas). Blank lines are dropped.
 */
export const parseCsv = (input: string): string[][] => {
  const textIn = input.replace(/^﻿/, '')
  const firstLine = textIn.slice(0, textIn.search(/\r?\n|$/))
  const sep =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let cell = ''
  let quoted = false
  for (let i = 0; i < textIn.length; i += 1) {
    const ch = textIn[i]
    if (quoted) {
      if (ch === '"' && textIn[i + 1] === '"') {
        cell += '"'
        i += 1
      } else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"' && cell === '') quoted = true
    else if (ch === sep) {
      row.push(cell)
      cell = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && textIn[i + 1] === '\n') i += 1
      row.push(cell)
      rows.push(row)
      row = []
      cell = ''
    } else cell += ch
  }
  row.push(cell)
  rows.push(row)
  return rows.filter((r) => r.some((c) => c.trim() !== ''))
}

/** A number cell: empty is null, a decimal comma is read as a point, anything else that is not a number is NaN. */
const numberCell = (raw: string | undefined): number | null => {
  const t = (raw ?? '').trim()
  return t === '' ? null : Number(t.replace(',', '.'))
}

const wallOf = (raw: string): WallTime | null => {
  const t = raw.trim()
  const iso = ISO_WALL.exec(t)
  if (iso) {
    const [, y, mo, d, h, mi, s] = iso
    return {
      y: Number(y),
      mo: Number(mo),
      d: Number(d),
      h: Number(h),
      mi: Number(mi),
      s: Number(s ?? 0),
    }
  }
  const hevy = HEVY_WALL.exec(t)
  if (!hevy) return null
  const [, d, mon, y, h, mi] = hevy
  const mo = MONTHS.indexOf((mon ?? '').toLowerCase()) + 1
  if (mo === 0) return null
  return { y: Number(y), mo, d: Number(d), h: Number(h), mi: Number(mi), s: 0 }
}

/** "1h 5m", "45m", "30s", or a bare number of seconds. */
const strongDuration = (raw: string | undefined): number => {
  const t = (raw ?? '').trim().toLowerCase()
  if (/^\d+$/.test(t)) return Number(t)
  const m = STRONG_DURATION.exec(t)
  if (!m || t === '') return 0
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
}

/** A bank id for a name: as written, else "Bench Press (Barbell)" read as "Barbell Bench Press". */
const idFor = (name: string, ids: Readonly<Record<string, string>>): string | null => {
  const direct = ids[normalizeName(name)]
  if (direct) return direct
  const paren = /^(.+?)\s*\(([^)]+)\)\s*$/.exec(name)
  return paren ? (ids[normalizeName(`${paren[2]} ${paren[1]}`)] ?? null) : null
}

interface Columns {
  source: ImportSource
  unitInFile: WeightUnit | null
  title: number
  start: number
  end: number
  duration: number
  exercise: number
  setOrder: number
  setType: number
  weight: number
  reps: number
  seconds: number
  rpe: number
}

const columnsOf = (header: readonly string[]): Columns | null => {
  const names = header.map((h) => h.trim().toLowerCase())
  const at = (name: string): number => names.indexOf(name)
  if (at('date') >= 0 && at('workout name') >= 0 && at('exercise name') >= 0 && at('weight') >= 0) {
    return {
      source: 'strong',
      unitInFile: null,
      title: at('workout name'),
      start: at('date'),
      end: -1,
      duration: at('duration'),
      exercise: at('exercise name'),
      setOrder: at('set order'),
      setType: -1,
      weight: at('weight'),
      reps: at('reps'),
      seconds: at('seconds'),
      rpe: at('rpe'),
    }
  }
  const kg = at('weight_kg')
  const lb = at('weight_lbs')
  if (
    at('title') >= 0 &&
    at('start_time') >= 0 &&
    at('exercise_title') >= 0 &&
    (kg >= 0 || lb >= 0)
  ) {
    return {
      source: 'hevy',
      unitInFile: kg >= 0 ? 'kg' : 'lb',
      title: at('title'),
      start: at('start_time'),
      end: at('end_time'),
      duration: -1,
      exercise: at('exercise_title'),
      setOrder: -1,
      setType: at('set_type'),
      weight: kg >= 0 ? kg : lb,
      reps: at('reps'),
      seconds: at('duration_seconds'),
      rpe: at('rpe'),
    }
  }
  return null
}

type SetOutcome =
  | { set: Omit<ImportSet, 'exercise_key' | 'set_index'> }
  | { skip: 'warmup' | 'other' }

/** One row's set in the app's terms, or why it is left out. */
const setOf = (cells: readonly string[], c: Columns, unit: WeightUnit): SetOutcome => {
  const cell = (i: number): string => (i >= 0 ? (cells[i] ?? '') : '')
  const order = cell(c.setOrder).trim()
  if (c.source === 'strong' && order !== '' && !/^\d+$/.test(order)) {
    return { skip: order.toUpperCase() === 'W' ? 'warmup' : 'other' }
  }
  if (c.source === 'hevy' && cell(c.setType).trim().toLowerCase() === 'warmup')
    return { skip: 'warmup' }
  const weight = numberCell(cell(c.weight))
  const reps = numberCell(cell(c.reps))
  const seconds = numberCell(cell(c.seconds))
  const rpeRaw = numberCell(cell(c.rpe))
  if ([weight, reps, seconds].some((n) => n !== null && !Number.isFinite(n)))
    return { skip: 'other' }
  const rpe = rpeRaw !== null && rpeRaw >= 1 && rpeRaw <= 10 ? Math.round(rpeRaw * 10) / 10 : null
  if ((reps ?? 0) <= 0 && (seconds ?? 0) > 0) {
    const s = Math.round(seconds ?? 0)
    return s <= MAX_SECONDS
      ? { set: { weight_kg: 0, reps: null, seconds: s, rpe } }
      : { skip: 'other' }
  }
  if (reps === null || reps <= 0) return { skip: 'other' }
  const r = Math.round(reps)
  const kg = weight !== null && weight > 0 ? kgFrom(weight, unit) : 0
  if (r > MAX_REPS || kg > MAX_KG) return { skip: 'other' }
  return { set: { weight_kg: kg, reps: r, seconds: null, rpe } }
}

interface Draft {
  session: ImportSession
  start: Date
  counts: Map<string, number>
}

/**
 * The workouts of a Strong or Hevy CSV export, or a message to show when the file is not one. Sessions are
 * oldest first; a workout with no set left to import is dropped.
 */
export const parseImport = (input: string, { unit, ids, now, tz }: ImportOptions): ImportParse => {
  const instantOf = (w: WallTime): Date | null => wallTimeInstant(w, tz)
  const [header, ...rows] = parseCsv(input)
  const c = header ? columnsOf(header) : null
  if (!c) return { ok: false, error: UNKNOWN_HEADER }
  const fileUnit = c.unitInFile ?? unit
  const drafts = new Map<string, Draft>()
  const unmatched = new Map<string, number>()
  let warmups = 0
  let otherSkipped = 0
  for (const cells of rows) {
    const cell = (i: number): string => (i >= 0 ? (cells[i] ?? '') : '')
    const startRaw = cell(c.start).trim()
    const title = cell(c.title).trim()
    const wall = wallOf(startRaw)
    const start = wall ? instantOf(wall) : null
    if (!start || start.getTime() < MIN_INSTANT || start > now) {
      otherSkipped += 1
      continue
    }
    const outcome = setOf(cells, c, fileUnit)
    if ('skip' in outcome) {
      if (outcome.skip === 'warmup') warmups += 1
      else otherSkipped += 1
      continue
    }
    const name = cell(c.exercise).trim()
    const id = idFor(name, ids)
    if (!id) {
      unmatched.set(name, (unmatched.get(name) ?? 0) + 1)
      continue
    }
    const sourceKey = `${startRaw}|${title}`
    let draft = drafts.get(sourceKey)
    if (!draft) {
      const end = c.end >= 0 ? wallOf(cell(c.end)) : null
      const endAt = end ? instantOf(end) : null
      const duration =
        endAt && endAt > start
          ? Math.round((endAt.getTime() - start.getTime()) / 1000)
          : strongDuration(cell(c.duration))
      const seconds = Math.min(duration, 86_400)
      const loggedAt = new Date(Math.min(start.getTime() + seconds * 1000, now.getTime()))
      draft = {
        start,
        counts: new Map(),
        session: {
          sourceKey,
          day: (title || FALLBACK_DAY).slice(0, MAX_DAY_LENGTH),
          started_at: start.toISOString(),
          logged_at: loggedAt.toISOString(),
          duration_seconds: Math.round((loggedAt.getTime() - start.getTime()) / 1000),
          exercises_done: [],
          sets: [],
        },
      }
      drafts.set(sourceKey, draft)
    }
    const index = (draft.counts.get(id) ?? 0) + 1
    if (index > MAX_SET_INDEX || draft.session.sets.length >= MAX_SETS_PER_SESSION) {
      otherSkipped += 1
      continue
    }
    draft.counts.set(id, index)
    if (!draft.session.exercises_done.includes(id)) draft.session.exercises_done.push(id)
    draft.session.sets.push({ exercise_key: id, set_index: index, ...outcome.set })
  }
  const sessions = [...drafts.values()]
    .sort((a, b) => a.start.getTime() - b.start.getTime())
    .map((d) => d.session)
  if (sessions.length === 0 && unmatched.size === 0 && warmups + otherSkipped === 0) {
    return { ok: false, error: EMPTY_FILE }
  }
  return {
    ok: true,
    preview: {
      source: c.source,
      unitInFile: c.unitInFile,
      sessions,
      setCount: sessions.reduce((n, s) => n + s.sets.length, 0),
      unmatched: [...unmatched.entries()]
        .map(([name, sets]) => ({ name, sets }))
        .sort((a, b) => b.sets - a.sets || a.name.localeCompare(b.name)),
      warmups,
      otherSkipped,
    },
  }
}

/**
 * The client id of an imported workout: a UUID made from a SHA-256 of the source and the workout's start and name
 * as the file writes them, so importing the same file again names the same sessions and writes nothing new.
 */
export const importClientId = async (source: ImportSource, sourceKey: string): Promise<string> => {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`spotter-import|${source}|${sourceKey}`),
  )
  const bytes = new Uint8Array(digest).slice(0, 16)
  // Version 8 (custom) and the RFC 4122 variant, so the value is a well-formed UUID.
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x80
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

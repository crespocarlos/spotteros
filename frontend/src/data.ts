// Every read and write of the app goes through this module. It talks to Supabase directly
// (PostgREST through `supabase.ts`, with the signed-in person's token): Postgres decides what the person may see and
// change (row-level security and the functions in db/migrations/), not a server in between.
//
//   enrollment()      who am I, am I on the list, what state is my account in (also binds on first sign-in)
//   save_profile()    validate and save the training profile
//   log_session()     a session and its sets in one transaction, idempotent on a client-generated id
//   last_sets()       the latest logged sets of each exercise key
//   schedules, preferences, sessions, session_sets, schedule_swaps   plain table reads; the policies key them to the person
//
// `createData(getClient, storage)` builds the API around any client with the shape of `DataClient` (supabase.ts), so
// the tests drive it with a stub. The app uses the instance at the bottom, whose client the sign-in
// module registers (auth.ts), so this file never imports the code that needs a browser.
import { INVITE_REQUIRED_PATTERN } from '../../lib/auth/inviteOnly.ts'
import { EQUIPMENT_LIST } from './constants/equipment.ts'
import { logger } from './logger.ts'
import type { DataClient, DataError } from './supabase.ts'
import type {
  EnrollmentState,
  GuidanceMap,
  InjuryTag,
  LastSets,
  Profile,
  Schedule,
  SessionRow,
  SetInput,
  SetRow,
  WorkoutLog,
} from './types.ts'
import { applySwaps, type OpenSwap } from './utils/applySwaps.ts'
import {
  GUIDANCE_SCHEMA,
  isGuidanceCache,
  parseGuidance,
  parseGuidanceMap,
} from './utils/guidanceGuard.ts'
import { parseSchedule } from './utils/scheduleGuard.ts'
import { buildLog } from './utils/statsUtils.ts'
import { GUIDANCE_CACHE_KEY, scheduleCacheKey } from './utils/userData.ts'

/**
 * What went wrong, in the terms the app has a screen or a message for:
 *   signed_out         no session, or the token is still rejected after a refresh (sign out, keep progress)
 *   auth_unavailable   Supabase answered 5xx: keep the session and offer a retry
 *   not_enrolled       the address is not on the list
 *   email_not_verified the address is not confirmed, so the account was not bound
 *   account_conflict   the address already moved to another sign-in once
 *   removed            the person was removed
 *   offline            the request never reached Supabase
 *   not_found          nothing matched (no schedule yet, a session outside the 24-hour window)
 *   invalid_schedule   the saved schedule does not have the shape the app reads
 *   schedule_too_new   the saved schedule's `schema_version` is newer than this app knows (the app is out of date)
 *   invalid_profile    the profile was rejected; `fields` has one message per field
 *   sets_conflict      the sets of a workout cannot be saved as they are (SQLSTATE CS409); the workout itself can
 *   invite_required    the sign-up was refused by the Before User Created hook: the address is not on the list
 *                      and holds no invite reservation (the sign-in screen asks for the code)
 *   error              anything else
 */
export type FailureKind =
  | 'signed_out'
  | 'auth_unavailable'
  | 'not_enrolled'
  | 'email_not_verified'
  | 'account_conflict'
  | 'removed'
  | 'offline'
  | 'not_found'
  | 'invalid_schedule'
  | 'schedule_too_new'
  | 'invalid_profile'
  | 'sets_conflict'
  | 'invite_required'
  | 'error'

export interface DataFailure {
  kind: FailureKind
  message?: string
  fields?: Record<string, string>
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: DataFailure }

export type ProfileMode = 'submit' | 'update' | 'resubmit'

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

const ok = <T>(data: T): Result<T> => ({ ok: true, data })
const fail = (kind: FailureKind, extra: Partial<DataFailure> = {}): Result<never> => ({
  ok: false,
  error: { kind, ...extra },
})

/** The failures about the person rather than the request: never hidden behind a device copy. */
const AUTH_KINDS: ReadonlySet<FailureKind> = new Set(['signed_out', 'removed', 'not_enrolled'])

const NETWORK_MESSAGE = /failed to fetch|fetch failed|network|load failed|networkerror|timed? ?out/i

interface ErrorLike {
  code?: unknown
  message?: unknown
  status?: unknown
  name?: unknown
}

/**
 * One mapper for every Supabase and Postgres error. `status` is the HTTP status when the client
 * gave one (a PostgREST response carries it next to the error object).
 */
/** Shown when the database refuses the 21st workout of a day. */
const DAILY_LIMIT_MESSAGE = 'You have logged the maximum number of workouts for today'

export function mapError(err: unknown, status?: number): DataFailure {
  const e = (typeof err === 'object' && err !== null ? err : {}) as ErrorLike
  const code = typeof e.code === 'string' ? e.code : ''
  const message = typeof e.message === 'string' ? e.message : String(err ?? '')
  const http = status ?? (typeof e.status === 'number' ? e.status : undefined)

  // The request never got an answer: the client turns a thrown fetch into an error with this text.
  if (err instanceof TypeError || http === 0 || (!http && NETWORK_MESSAGE.test(message))) {
    return { kind: 'offline', message }
  }
  // The sign-up hook's refusal (db/migrations/019_invite_first.sql), as Supabase Auth passes it on.
  if (INVITE_REQUIRED_PATTERN.test(message)) return { kind: 'invite_required', message }
  // A bad, expired or missing token: PostgREST says PGRST301 (JWT expired or invalid) or PGRST302
  // (no token for a role that needs one), the database says 'not signed in' (42501 from the
  // functions), and anon asking for a table is a 401.
  if (
    http === 401 ||
    code === 'PGRST301' ||
    code === 'PGRST302' ||
    code === 'PGRST303' ||
    /not signed in|jwt expired|invalid jwt|auth session missing/i.test(message) ||
    e.name === 'AuthSessionMissingError'
  ) {
    return { kind: 'signed_out', message }
  }
  if (code === 'CS409') return { kind: 'sets_conflict', message }
  // The server's daily cap (the 21st workout in 24 hours): say it in words.
  if (/at most 20 sessions a day/i.test(message))
    return { kind: 'error', message: DAILY_LIMIT_MESSAGE }
  if (http !== undefined && http >= 500) return { kind: 'auth_unavailable', message }
  return { kind: 'error', message }
}

// ---------- pure helpers (exported for the tests) ----------

/** Whole seconds, 0 when missing or not a number, (the column is an integer). */
export const wholeSeconds = (v: unknown): number => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) ? Math.min(Math.max(n, 0), 2147483647) : 0
}

const EQUIPMENT_KEYS = EQUIPMENT_LIST.map((e) => e.key)
const INJURY_TAGS: InjuryTag[] = [
  'shoulder',
  'elbow',
  'wrist',
  'lower-back',
  'knee',
  'hip',
  'neck',
  'other',
]

const textOrNull = (v: unknown): string | null =>
  v === null || v === undefined || String(v).trim() === '' ? null : String(v)
const numberOrNull = (v: unknown): number | null =>
  v === null || v === undefined ? null : Number(v)

const parseList = <T extends string>(json: unknown, allowed: readonly T[]): T[] | null => {
  if (json === null || json === undefined) return null
  try {
    const value: unknown = JSON.parse(String(json))
    if (!Array.isArray(value)) return null
    return value.filter(
      (v): v is T => typeof v === 'string' && (allowed as readonly string[]).includes(v),
    )
  } catch (error) {
    logger.warn('list', error)
    return null
  }
}

export type PreferencesRow = Record<string, unknown>

/** The profile the form reads from a `preferences` row (the port of rowToProfile). */
export function rowToProfile(row: PreferencesRow): Profile {
  return {
    experience: textOrNull(row.experience) as Profile['experience'],
    goal: textOrNull(row.goal) as Profile['goal'],
    days_min: numberOrNull(row.days_min),
    days_max: numberOrNull(row.days_max),
    session_minutes: numberOrNull(row.session_minutes),
    equipment: parseList(row.equipment_json, EQUIPMENT_KEYS),
    avoid_equipment: parseList(row.avoid_equipment_json, EQUIPMENT_KEYS),
    injuries: parseList(row.injuries_json, INJURY_TAGS),
    injury_note: textOrNull(row.injury_note),
    avoid_note: textOrNull(row.avoid_note),
    favourites_note: textOrNull(row.favourites_note),
    remarks: textOrNull(row.remarks),
  }
}

const PROFILE_COLUMNS =
  'experience, goal, days_min, days_max, session_minutes, equipment_json, avoid_equipment_json, injuries_json, injury_note, avoid_note, favourites_note, remarks, onboarding_complete'
const SESSION_COLUMNS =
  'id, workout, day, duration_seconds, logged_at, effort, user_id, exercise_end_at, started_at, block_id, exercises_done, client_id'
// Supabase returns at most 1000 rows per request (a project setting): read the history in pages.
const PAGE = 1000

interface SessionDbRow {
  id: number | string
  workout: string
  day: string
  duration_seconds: number | string
  logged_at: string
  effort: number | string | null
  user_id: string | null
  exercise_end_at: string | null
  started_at?: string | null
  block_id?: number | string | null
  exercises_done?: string | string[] | null
  client_id?: string | null
}

const parseDone = (raw: unknown): string[] | null => {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch (error) {
      logger.warn('json', error)
      return null
    }
  }
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null
}

const toSessionRow = (r: SessionDbRow): SessionRow => {
  let end: Record<string, string> | null = null
  if (r.exercise_end_at !== null && r.exercise_end_at !== undefined) {
    try {
      const parsed: unknown = JSON.parse(String(r.exercise_end_at))
      end = parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : null
    } catch (error) {
      logger.warn('end', error)
      end = null
    }
  }
  return {
    id: Number(r.id),
    workout: String(r.workout),
    day: String(r.day),
    duration_seconds: Number(r.duration_seconds),
    logged_at: String(r.logged_at),
    effort: r.effort !== null && r.effort !== undefined ? Number(r.effort) : null,
    user_id: r.user_id !== null && r.user_id !== undefined ? String(r.user_id) : null,
    exercise_end_at: end,
    started_at: r.started_at ?? null,
    block_id: r.block_id !== null && r.block_id !== undefined ? Number(r.block_id) : null,
    exercises_done: parseDone(r.exercises_done),
    client_id: r.client_id ?? null,
  }
}

const isEnrollmentState = (v: unknown): v is EnrollmentState =>
  typeof v === 'object' && v !== null && typeof (v as { state?: unknown }).state === 'string'

// ---------- the API ----------

export interface SessionsResult {
  sessions: SessionRow[]
  log: WorkoutLog
}

export interface LogSessionInput {
  workout: string
  day: string
  duration_seconds: number
  exercise_end_at?: Record<string, string>
  /** Made once per workout and kept across retries: the same id never makes a second session. */
  client_id?: string
  started_at?: string
  block_id?: number
  /** Keys of the exercises completed, with or without sets. */
  exercises_done?: string[]
  sets?: SetInput[]
}

/** `created` is false when the server already had a session with this `client_id` (a retry or a double Done). */
export interface LoggedSession {
  id: number
  created: boolean
  client_id: string
}

/** A client-generated id for `log_session` (`crypto.randomUUID`, or a v4 built from `getRandomValues`, or Math.random as the last resort). */
export function newClientId(): string {
  const c = (
    globalThis as {
      crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => unknown }
    }
  ).crypto
  if (typeof c?.randomUUID === 'function') return c.randomUUID()
  const bytes = new Uint8Array(16)
  if (typeof c?.getRandomValues === 'function') c.getRandomValues(bytes)
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256)
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

interface SetDbRow {
  exercise_key: string
  session_id: number | string
  set_index: number | string
  weight_kg: number | string
  reps: number | string | null
  seconds?: number | string | null
  rpe: number | string | null
}

const toSetRow = (r: SetDbRow): SetRow => ({
  exercise_key: String(r.exercise_key),
  session_id: Number(r.session_id),
  set_index: Number(r.set_index),
  weight_kg: Number(r.weight_kg),
  reps: r.reps === null || r.reps === undefined ? null : Number(r.reps),
  seconds: r.seconds === null || r.seconds === undefined ? null : Number(r.seconds),
  rpe: r.rpe === null || r.rpe === undefined ? null : Number(r.rpe),
})

/** The how-to text kept on the device. */
interface GuidanceCopy {
  version: string
  items: GuidanceMap
  /** Some rows did not parse (or disagreed on the version): download again next time. */
  partial: boolean
}

interface GuidanceResult {
  items: GuidanceMap
  version: string | null
  stale: boolean
}

/** `last_sets` answers for at most this many keys. */
const MAX_LAST_SETS_KEYS = 100
/** Rows per key `loadRecentSets` reads: a few workouts of a few sets each. */
const RECENT_ROWS_PER_KEY = 30

export function createData(getClient: () => DataClient, storage: StorageLike | null) {
  const readStorage = (key: string): string | null => {
    try {
      return storage?.getItem(key) ?? null
    } catch (error) {
      logger.warn('cache-r', error)
      return null
    }
  }
  const writeStorage = (key: string, value: string): void => {
    try {
      storage?.setItem(key, value)
    } catch (error) {
      logger.warn('cache-w', error)
      /* private mode or a full disk: the cache is only a convenience */
    }
  }
  const removeStorage = (key: string): void => {
    try {
      storage?.removeItem(key)
    } catch (error) {
      logger.warn('cache-d', error)
    }
  }

  /**
   * Run one request. A thrown error (a failed fetch) and a returned error both become a failure.
   * `signedIn: false` skips the session check and the refresh; runs as anon when no session is held.
   */
  const attempt = async <T>(
    run: (client: DataClient) => PromiseLike<{
      data: T | null
      error: DataError | null
      status?: number
    }>,
    { signedIn = true }: { signedIn?: boolean } = {},
  ): Promise<Result<T | null>> => {
    let client: DataClient
    try {
      client = getClient()
    } catch (err) {
      return fail('error', { message: err instanceof Error ? err.message : String(err) })
    }
    const once = async (): Promise<Result<T | null>> => {
      try {
        const res = await run(client)
        if (res.error) return { ok: false, error: mapError(res.error, res.status) }
        return ok(res.data)
      } catch (err) {
        return { ok: false, error: mapError(err) }
      }
    }
    if (!signedIn) return once()
    // No session at all: nothing to send, and nothing a refresh can fix.
    try {
      const { data } = await client.auth.getSession()
      if (!data.session) return fail('signed_out')
    } catch (err) {
      return { ok: false, error: mapError(err) }
    }
    const first = await once()
    if (first.ok || first.error.kind !== 'signed_out') return first
    // A token that went stale while the app slept is the usual cause: refresh once and try again.
    try {
      const { data } = await client.auth.refreshSession()
      if (!data.session) return first
    } catch (error) {
      logger.warn('refresh', error)
      return first
    }
    return once()
  }

  /**
   * A write that hit a 5xx is a database fault, not a sign-in one: report it as `error` so the form
   * the person is filling in stays on screen with its inline retry message.
   */
  const asWriteFailure = <T>(res: Result<T>): Result<T> =>
    res.ok || res.error.kind !== 'auth_unavailable'
      ? res
      : { ok: false, error: { ...res.error, kind: 'error' } }

  const loadEnrollment = async (): Promise<Result<EnrollmentState>> => {
    const res = await attempt<unknown>((c) => c.rpc('enrollment'))
    if (!res.ok) return res
    const body = res.data as { error?: string } | null
    if (body && typeof body === 'object' && 'error' in body) {
      if (body.error === 'email_not_verified') return fail('email_not_verified')
      if (body.error === 'account_conflict') return fail('account_conflict')
      return fail('error', { message: String(body.error) })
    }
    if (!isEnrollmentState(res.data)) return fail('error', { message: 'unexpected answer' })
    return ok(res.data)
  }

  /** The saved profile, or `profile: null` when the person has no row yet. */
  const loadProfile = async (): Promise<Result<{ profile: Profile | null }>> => {
    const res = await attempt<PreferencesRow>((c) =>
      c.from('preferences').select(PROFILE_COLUMNS).maybeSingle(),
    )
    if (!res.ok) return res
    return ok({ profile: res.data ? rowToProfile(res.data) : null })
  }

  const saveProfile = async (mode: ProfileMode, profile: unknown): Promise<Result<null>> => {
    const res = await attempt<{ ok: boolean; error?: string; fields?: Record<string, string> }>(
      (c) => c.rpc('save_profile', { mode, profile }),
    )
    if (!res.ok) return asWriteFailure(res)
    const body = res.data
    if (body?.ok) return ok(null)
    switch (body?.error) {
      case 'invalid_profile':
        return fail('invalid_profile', { fields: body.fields ?? {} })
      case 'not_enrolled':
        return fail('not_enrolled')
      case 'removed':
        return fail('removed')
      case 'not_found':
        return fail('not_found')
      default:
        return fail('error', { message: String(body?.error ?? 'unexpected answer') })
    }
  }

  /** The schedule last saved on this device for this person, or null. */
  const readCachedSchedule = (userId: string): Schedule | null => {
    const raw = readStorage(scheduleCacheKey(userId))
    if (!raw) return null
    try {
      const parsed: unknown = JSON.parse(raw)
      const checked = parseSchedule(parsed)
      return checked.ok ? checked.schedule : null
    } catch (error) {
      logger.warn('plan-json', error)
      return null
    }
  }

  /**
   * The person's schedule, saved on this device under their own id. When the network is down the
   * saved copy is served (`fromCache: true`); a different person never reads it, because the key
   * holds the id and everything is cleared when the person changes. The open swaps of the block
   * (`schedule_swaps`) are applied with `applySwaps`, and the merged schedule is what is cached; when
   * they cannot be read for a reason about the person (signed out, removed, not enrolled) that failure
   * is returned, otherwise the cached copy of the same block is served (`fromCache: true`), else the
   * saved plan with `swapsFailed` (the app says so).
   */
  const loadSchedule = async (
    userId: string,
  ): Promise<Result<{ schedule: Schedule; fromCache: boolean; swapsFailed?: true }>> => {
    const res = await attempt<{ content: string }>((c) =>
      c.from('schedules').select('content').maybeSingle(),
    )
    if (!res.ok) {
      if (res.error.kind === 'offline') {
        const cached = readCachedSchedule(userId)
        if (cached) return ok({ schedule: cached, fromCache: true })
      }
      return res
    }
    if (!res.data?.content) return fail('not_found')
    let parsed: unknown
    try {
      parsed = JSON.parse(String(res.data.content))
    } catch (error) {
      logger.error('plan', error)
      return fail('invalid_schedule', { message: 'the saved schedule is not valid JSON' })
    }
    const checked = parseSchedule(parsed)
    if (checked.ok === false && checked.tooNew) {
      // The device copy is an older block: drop it, so an offline start cannot serve it for training.
      removeStorage(scheduleCacheKey(userId))
      return fail('schedule_too_new', { message: checked.message })
    }
    if (!checked.ok) return fail('invalid_schedule', { message: checked.message })
    const saved = checked.schedule
    const blockId = saved.block_id
    if (typeof blockId !== 'number') {
      writeStorage(scheduleCacheKey(userId), JSON.stringify(saved))
      return ok({ schedule: saved, fromCache: false })
    }
    // The open swaps of this block, applied on read (oldest first, so a later row wins for its
    // slot): the coach's saved schedule is never edited.
    const swaps = await attempt<OpenSwap[]>((c) =>
      c
        .from('schedule_swaps')
        .select('day_index,slot_index,to_exercise_id')
        .eq('block_id', blockId)
        .is('ended_at', null)
        .order('created_at', { ascending: true })
        .order('id', { ascending: true }),
    )
    if (!swaps.ok) {
      // A failure about the person (signed out, removed, not enrolled) is theirs to handle.
      if (AUTH_KINDS.has(swaps.error.kind)) return fail(swaps.error.kind, swaps.error)
      logger.warn('swaps', swaps.error)
      // The copy on this device already has this block's swaps applied, as of its last read: it is
      // served as a device copy. Without one, the plan as saved, and the app says the swaps are missing.
      const cached = readCachedSchedule(userId)
      if (cached?.block_id === blockId) return ok({ schedule: cached, fromCache: true })
      return ok({ schedule: saved, fromCache: false, swapsFailed: true })
    }
    const schedule = applySwaps(saved, swaps.data ?? [])
    writeStorage(scheduleCacheKey(userId), JSON.stringify(schedule))
    return ok({ schedule, fromCache: false })
  }

  /** Every session of the signed-in person, oldest first, and the per-workout aggregate. */
  const loadSessions = async (): Promise<Result<SessionsResult>> => {
    const rows: SessionRow[] = []
    for (let from = 0; ; from += PAGE) {
      const res = await attempt<SessionDbRow[]>((c) =>
        c
          .from('sessions')
          .select(SESSION_COLUMNS)
          .order('logged_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, from + PAGE - 1),
      )
      if (!res.ok) return res
      const page = res.data ?? []
      rows.push(...page.map(toSessionRow))
      if (page.length < PAGE) break
    }
    return ok({ sessions: rows, log: buildLog(rows) })
  }

  /**
   * Save a finished workout and its sets with one `log_session` call. The server sets the owner and the
   * time. `client_id` makes it idempotent: send the same one on every retry of the same workout and a
   * lost answer cannot make a second session (`created: false` says the first one was found).
   */
  const logSession = async (input: LogSessionInput): Promise<Result<LoggedSession>> => {
    if (!input.workout || !input.day) return fail('error', { message: 'Missing workout or day' })
    const clientId = input.client_id ?? newClientId()
    const payload = {
      client_id: clientId,
      workout: input.workout,
      day: input.day,
      duration_seconds: wholeSeconds(input.duration_seconds),
      exercise_end_at: input.exercise_end_at ?? null,
      started_at: input.started_at ?? null,
      block_id: input.block_id ?? null,
      exercises_done: input.exercises_done ?? null,
      sets: input.sets ?? [],
    }
    const res = await attempt<{ id: number | string; created?: boolean }>((c) =>
      c.rpc('log_session', { payload }),
    )
    if (!res.ok) {
      const failed: Result<LoggedSession> = asWriteFailure<LoggedSession>({
        ok: false,
        error: res.error,
      })
      if (failed.ok || failed.error.kind !== 'error') return failed
      // A refused insert (row-level security) may mean the person was removed while the app was open:
      // ask once, so they get the screen they would get on reload instead of a bare "failed".
      const state = await loadEnrollment()
      if (state.ok && state.data.state === 'removed') return fail('removed')
      if (state.ok && state.data.state === 'unknown') return fail('not_enrolled')
      return failed
    }
    if (!res.data || res.data.id === undefined || res.data.id === null) {
      return fail('error', { message: 'unexpected answer' })
    }
    return ok({
      id: Number(res.data.id),
      created: res.data.created !== false,
      client_id: clientId,
    })
  }

  /**
   * The sets of the latest session in which each exercise key was logged, by key; a key never logged
   * is absent. At most 100 keys are asked about. One `last_sets` call (a table read would stop at
   * 1000 rows).
   */
  const loadLastSets = async (
    keys: readonly string[],
  ): Promise<Result<Record<string, LastSets>>> => {
    const asked = [...new Set(keys.filter((k) => k !== ''))].slice(0, MAX_LAST_SETS_KEYS)
    if (asked.length === 0) return ok({})
    const res = await attempt<(SetDbRow & { logged_at: string })[]>((c) =>
      c.rpc('last_sets', { keys: asked }),
    )
    if (!res.ok) return res
    if (!Array.isArray(res.data)) return fail('error', { message: 'unexpected answer' })
    const out: Record<string, LastSets> = {}
    for (const row of res.data) {
      const set = toSetRow(row)
      const entry = out[set.exercise_key] ?? {
        session_id: set.session_id,
        logged_at: String(row.logged_at),
        sets: [],
      }
      entry.sets.push(set)
      out[set.exercise_key] = entry
    }
    for (const entry of Object.values(out)) entry.sets.sort((a, b) => a.set_index - b.set_index)
    return ok(out)
  }

  /**
   * The latest sets of these exercises, newest session first, at most 30 rows per key (one request
   * per key, together): what the suggested weight looks back over after a deload
   * (`utils/progression.ts`). The first failure is returned.
   */
  const loadRecentSets = async (keys: readonly string[]): Promise<Result<SetRow[]>> => {
    const asked = [...new Set(keys.filter((k) => k !== ''))].slice(0, MAX_LAST_SETS_KEYS)
    const answers = await Promise.all(
      asked.map((key) =>
        attempt<SetDbRow[]>((c) =>
          c
            .from('session_sets')
            .select('exercise_key, session_id, set_index, weight_kg, reps, seconds, rpe')
            .eq('exercise_key', key)
            .order('session_id', { ascending: false })
            .limit(RECENT_ROWS_PER_KEY),
        ),
      ),
    )
    const rows: SetRow[] = []
    for (const res of answers) {
      if (!res.ok) return res
      rows.push(...(res.data ?? []).map(toSetRow))
    }
    return ok(rows)
  }

  /** Every set of one session, in exercise and set order. */
  const loadSets = async (sessionId: number): Promise<Result<SetRow[]>> => {
    if (!Number.isInteger(sessionId) || sessionId < 1) return fail('not_found')
    const res = await attempt<SetDbRow[]>((c) =>
      c
        .from('session_sets')
        .select('exercise_key, session_id, set_index, weight_kg, reps, seconds, rpe')
        .eq('session_id', sessionId)
        .order('exercise_key', { ascending: true })
        .order('set_index', { ascending: true }),
    )
    if (!res.ok) return res
    return ok((res.data ?? []).map(toSetRow))
  }

  /** Every set the signed-in person ever logged, in session order (the Progress charts read them), paged like the sessions. */
  const loadAllSets = async (): Promise<Result<SetRow[]>> => {
    const rows: SetRow[] = []
    for (let from = 0; ; from += PAGE) {
      const res = await attempt<SetDbRow[]>((c) =>
        c
          .from('session_sets')
          .select('exercise_key, session_id, set_index, weight_kg, reps, seconds, rpe')
          .order('session_id', { ascending: true })
          .order('exercise_key', { ascending: true })
          .order('set_index', { ascending: true })
          .range(from, from + PAGE - 1),
      )
      if (!res.ok) return res
      const page = res.data ?? []
      rows.push(...page.map(toSetRow))
      if (page.length < PAGE) break
    }
    return ok(rows)
  }

  /** Rate a session 1 to 5 (null clears it). Only the person's own, within 24 hours of logging it. */
  const rateSession = async (id: number, effort: number | null): Promise<Result<null>> => {
    if (effort !== null && (!Number.isInteger(effort) || effort < 1 || effort > 5)) {
      return fail('error', { message: 'effort must be integer 1-5 or null' })
    }
    if (!Number.isInteger(id) || id < 1) return fail('not_found')
    const res = await attempt<{ id: number }[]>((c) =>
      c.from('sessions').update({ effort }).eq('id', id).select('id'),
    )
    if (!res.ok) return asWriteFailure(res)
    // An update that matches nothing is not an error in Postgres: it means another person's
    // session, one that does not exist, or one logged more than 24 hours ago.
    if (!res.data || res.data.length === 0) return fail('not_found')
    return ok(null)
  }

  /** The parsed copy of the cache text last read: the text is parsed once, not on every call. */
  let guidanceMemo: { raw: string; value: GuidanceCopy | null } | null = null

  /** What the device holds from the last download, or null (nothing yet, another schema, or a value that does not parse). */
  const readCachedGuidance = (): GuidanceCopy | null => {
    const raw = readStorage(GUIDANCE_CACHE_KEY)
    if (raw === null) return null
    if (guidanceMemo?.raw === raw) return guidanceMemo.value
    let value: GuidanceCopy | null = null
    try {
      const parsed: unknown = JSON.parse(raw)
      if (isGuidanceCache(parsed)) {
        value = {
          version: parsed.version,
          items: parseGuidanceMap(parsed.items),
          partial: parsed.partial === true,
        }
      }
    } catch (error) {
      logger.warn('guide', error)
      /* not JSON: no copy */
    }
    guidanceMemo = { raw, value }
    return value
  }

  const downloadGuidance = async (): Promise<Result<GuidanceResult>> => {
    const cached = readCachedGuidance()
    const fromCache = (): Result<GuidanceResult> =>
      cached ? ok({ items: cached.items, version: cached.version, stale: true }) : fail('offline')
    // A sign-out is not a reason to show cached text (the app signs out first); a lost connection
    // or a server fault is.
    const useCache = (failure: DataFailure): boolean =>
      cached !== null && ['offline', 'auth_unavailable', 'error'].includes(failure.kind)
    const head = await attempt<{ content_version: string }[]>((c) =>
      c.from('exercise_guidance').select('content_version').range(0, 0),
    )
    if (!head.ok) return useCache(head.error) ? fromCache() : head
    const headVersion = head.data?.[0]?.content_version
    // An empty table is what a removed person sees: keep what is cached, cache nothing new.
    if (typeof headVersion !== 'string') {
      return ok({ items: cached?.items ?? {}, version: cached?.version ?? null, stale: false })
    }
    // A copy that lacked rows (partial) is downloaded again even at the same version.
    if (cached && cached.version === headVersion && !cached.partial) {
      return ok({ items: cached.items, version: headVersion, stale: false })
    }
    const rows = await attempt<{ exercise_id: string; content_version: string; content: string }[]>(
      (c) =>
        c
          .from('exercise_guidance')
          .select('exercise_id, content_version, content')
          .order('exercise_id', { ascending: true })
          .range(0, PAGE - 1),
    )
    if (!rows.ok) return useCache(rows.error) ? fromCache() : rows
    const list = rows.data ?? []
    if (list.length === 0) {
      return ok({ items: cached?.items ?? {}, version: cached?.version ?? null, stale: false })
    }
    const items: GuidanceMap = {}
    for (const row of list) {
      try {
        const g = parseGuidance(JSON.parse(row.content))
        if (g) items[String(row.exercise_id)] = g
      } catch (error) {
        logger.warn('guide-row', error)
        /* a row that is not JSON is skipped */
      }
    }
    // The version is the one the downloaded rows carry (a migration may have run since the first
    // query). Rows that disagree on it, or that did not parse, make the copy partial: it still
    // answers offline, but the next visit downloads again.
    const versions = new Set(list.map((r) => r.content_version))
    const version = String(list[0]?.content_version)
    const partial = versions.size > 1 || Object.keys(items).length < list.length
    writeStorage(
      GUIDANCE_CACHE_KEY,
      JSON.stringify({ schema: GUIDANCE_SCHEMA, version, partial, items }),
    )
    return ok({ items, version, stale: false })
  }

  let guidanceInFlight: Promise<Result<GuidanceResult>> | null = null

  /**
   * The how-to text of every exercise, by bank id. One small request asks the database for the
   * content version; the rows are downloaded only when it differs from the version cached on the
   * device, so a visit costs one tiny query and offline (or a server fault) still answers from the
   * cache. `stale` is true when the answer came from the cache because the request failed. Calls
   * made while one is running share it (every "How to" tap would otherwise start its own).
   */
  const loadGuidance = (): Promise<Result<GuidanceResult>> => {
    guidanceInFlight ??= downloadGuidance().finally(() => {
      guidanceInFlight = null
    })
    return guidanceInFlight
  }

  /** One function call for the lazy account module (terms, export, delete, invite): the same session handling and error mapper as every read here. */
  const rpc = <T>(name: string, args?: Record<string, unknown>): Promise<Result<T | null>> =>
    attempt<T>((c) => c.rpc(name, args))

  /** A function call before sign-in (`reserve_invite`, the one function `anon` may execute). */
  const publicRpc = <T>(name: string, args?: Record<string, unknown>): Promise<Result<T | null>> =>
    attempt<T>((c) => c.rpc(name, args), { signedIn: false })

  return {
    rpc,
    publicRpc,
    /** A table read for a lazy module (`exerciseApi.ts`), with the same refresh and error mapper. */
    query: attempt,
    loadEnrollment,
    loadProfile,
    saveProfile,
    loadSchedule,
    readCachedSchedule,
    loadSessions,
    logSession,
    loadLastSets,
    loadRecentSets,
    loadSets,
    loadAllSets,
    rateSession,
    loadGuidance,
    readCachedGuidance,
  }
}

// ---------- the instance the app uses ----------

let provider: (() => DataClient) | null = null

/** auth.ts registers how to get the Supabase client; this module never imports it. */
export const setClientProvider = (fn: () => DataClient): void => {
  provider = fn
}

const appStorage = (): StorageLike | null => {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch (error) {
    logger.warn('store', error)
    return null
  }
}

export const data = createData(() => {
  if (!provider) throw new Error('The data client is not registered.')
  return provider()
}, appStorage())

// The one place the app touches `localStorage` for its own JSON. Every call is guarded: a private
// window, a full disk or a blocked store answers with "nothing there" instead of throwing, and the
// failure is reported with `logger.warn`, once per key, action and message, so it is not silent.

import { logger } from '../logger.ts'
import { isWeightUnit, type WeightUnit } from './units.ts'

type Action = 'read' | 'write' | 'remove'

const report = (key: string, action: Action, error: unknown): void =>
  logger.warn(`storage ${action} "${key}"`, error)

/** The stored value when it parses and `guard` accepts it; otherwise null (a missing key is not a failure). */
export const readJson = <T>(key: string, guard: (value: unknown) => value is T): T | null => {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const value: unknown = JSON.parse(raw)
    return guard(value) ? value : null
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

/** A value stored as plain text (not JSON), such as the device owner's user id; null when missing or unreadable. */
export const readText = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

export const writeJson = (key: string, value: unknown): void => {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch (error) {
    report(key, 'write', error)
  }
}

export const removeKey = (key: string): void => {
  try {
    localStorage.removeItem(key)
  } catch (error) {
    report(key, 'remove', error)
  }
}

/** The invite code typed on the sign-in screen, kept for this tab until it is redeemed (inviteFirst.ts). */
const INVITE_CODE_KEY = 'invite-code'

/**
 * A string kept for this tab only (`sessionStorage`): gone when the tab closes. `null` removes it.
 * Guarded like the rest: a blocked store reads as nothing.
 */
const readTabText = (key: string): string | null => {
  try {
    return sessionStorage.getItem(key)
  } catch (error) {
    report(key, 'read', error)
    return null
  }
}

const writeTabText = (key: string, value: string | null): void => {
  try {
    if (value === null) sessionStorage.removeItem(key)
    else sessionStorage.setItem(key, value)
  } catch (error) {
    report(key, value === null ? 'remove' : 'write', error)
  }
}

/** The code entered before sign-in, for the redeem form; null when there is none. */
export const savedInviteCode = (): string | null => readTabText(INVITE_CODE_KEY)
export const saveInviteCode = (code: string): void => writeTabText(INVITE_CODE_KEY, code.trim())
export const forgetInviteCode = (): void => writeTabText(INVITE_CODE_KEY, null)

// Per-user data kept in the browser: the plan cache, workout progress, the timer. None of it may
// survive a change of person, so it is cleared on sign-out and whenever a different person signs in.

export const USER_ID_KEY = 'spotter_user_id'
export const SCHEDULE_CACHE = 'schedule-cache'
/**
 * The last schedule saved on this device, one key per person. The key holds the user id, so a
 * different person never reads it, and clearUserData removes every key that is not the session's.
 */
const SCHEDULE_CACHE_PREFIX = 'spotter_schedule_cache:'
export const scheduleCacheKey = (userId: string): string => `${SCHEDULE_CACHE_PREFIX}${userId}`
/**
 * The how-to text cached on the device (public content, but it is only meant for enrolled people, so
 * it goes with the rest on sign-out and on a change of person: `clearUserData` removes every key).
 */
export const GUIDANCE_CACHE_KEY = 'spotter_guidance_cache'
/**
 * The time zone the server last accepted for a person, one key per person (`spotter_timezone:<userId>`), and the
 * device zone it refused (`:refused`, so a name Postgres lacks is not retried every launch). A different person
 * on the same device never reads them, and `clearUserData` removes every key but the session's, these included.
 */
const ZONE_PREFIX = 'spotter_timezone:'
export const zoneKey = (userId: string): string => `${ZONE_PREFIX}${userId}`
export const zoneRefusedKey = (userId: string): string => `${ZONE_PREFIX}${userId}:refused`
/**
 * The weight unit the server last gave for a person (`spotter_weight_unit:<userId>`), so the first render already
 * shows their unit, offline too. The server's `preferences.weight_unit` is the truth; this is its copy.
 */
const UNIT_PREFIX = 'spotter_weight_unit:'
export const unitKey = (userId: string): string => `${UNIT_PREFIX}${userId}`

/**
 * One-time carry-over: earlier builds stored the app's keys under `cebola_`. Each is copied to its `spotter_`
 * twin (unless that already exists) and removed, so a device keeps its plan, drafts and running workout. Runs at
 * startup before anything reads storage (`main.tsx`). The old owner marker is copied first and left in place: an
 * earlier build still open in another window, or a rollback, would otherwise find no owner and clear the device.
 * Remove in the next major, with `LEGACY_TIMER_KEY` in `useActiveWorkout.ts`.
 */
const OLD_PREFIX = 'cebola_'
const OLD_USER_ID_KEY = `${OLD_PREFIX}user_id`

export function migrateStorageKeys(storage: StorageLike): void {
  const old: string[] = []
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(OLD_PREFIX) && key !== OLD_USER_ID_KEY) old.push(key)
    }
  } catch (error) {
    logger.warn('storage-keys', error)
  }
  for (const key of [OLD_USER_ID_KEY, ...old]) {
    try {
      const twin = `spotter_${key.slice(OLD_PREFIX.length)}`
      const value = storage.getItem(key)
      if (value !== null && storage.getItem(twin) === null) storage.setItem(twin, value)
      if (key !== OLD_USER_ID_KEY) storage.removeItem(key)
    } catch (error) {
      logger.warn('storage-keys', error)
    }
  }
}

/**
 * The zone remembered for the person who owns this device's data, read synchronously so the very first render
 * already counts its days in it; null when none, or when the value is not a zone this browser knows.
 */
export function rememberedZone(storage: StorageLike): string | null {
  try {
    const userId = storage.getItem(USER_ID_KEY)
    const raw = userId ? storage.getItem(zoneKey(userId)) : null
    const zone: unknown = raw === null ? null : JSON.parse(raw)
    if (typeof zone !== 'string' || zone === '') return null
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return zone
  } catch (error) {
    logger.warn('user-zone', error)
    return null
  }
}

/**
 * The weight unit remembered for `userId` (by default the person who owns this device's data), read
 * synchronously; kg when none, or when there is no person.
 */
export function rememberedUnit(storage: StorageLike, userId?: string | null): WeightUnit {
  try {
    const who = userId === undefined ? storage.getItem(USER_ID_KEY) : userId
    const raw = who ? storage.getItem(unitKey(who)) : null
    const unit: unknown = raw === null ? null : JSON.parse(raw)
    return isWeightUnit(unit) ? unit : 'kg'
  } catch (error) {
    logger.warn('weight-unit', error)
    return 'kg'
  }
}
/** Cache Storage left by earlier builds (the service worker cached function responses); nothing reads it now. */
export const LEGACY_FUNCTIONS_CACHE = 'functions-cache'
const CACHES_TO_CLEAR = [SCHEDULE_CACHE, LEGACY_FUNCTIONS_CACHE]
/** The Supabase client keeps its own session under keys with this prefix. */
const SESSION_KEY_PREFIX = 'sb-'

/**
 * True when the Supabase client has a session stored (`sb-<project>-auth-token`). Read before the
 * session is loaded, to decide synchronously whether the saved plan may be drawn at all.
 */
export function hasStoredSession(storage: StorageLike): boolean {
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(SESSION_KEY_PREFIX) && key.endsWith('-auth-token')) return true
    }
  } catch (error) {
    logger.warn('user-store', error)
    /* storage unavailable */
  }
  return false
}

export interface StorageLike {
  readonly length: number
  key(index: number): string | null
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface CachesLike {
  delete(cacheName: string): Promise<boolean>
}

/**
 * Remove everything stored for the person: every `localStorage` key except those starting with
 * `keepPrefix`, and the service-worker caches that held their responses. Sign-out keeps nothing; a
 * change of person keeps the Supabase session keys, because they belong to the person who just
 * signed in. Returns how many keys were removed (the owner marker does not count).
 */
export async function clearUserData({
  storage,
  caches,
  keepPrefix,
}: {
  storage: StorageLike
  caches?: CachesLike | undefined
  keepPrefix?: string
}): Promise<number> {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key !== null) keys.push(key)
  }
  let removed = 0
  for (const key of keys) {
    if (keepPrefix && key.startsWith(keepPrefix)) continue
    storage.removeItem(key)
    if (key !== USER_ID_KEY) removed += 1
  }
  for (const name of CACHES_TO_CLEAR) {
    try {
      await caches?.delete(name)
    } catch (error) {
      logger.warn('user-cache', error)
      /* the cache API can be unavailable (private mode, old browsers) */
    }
  }
  return removed
}

/**
 * Called when a session loads. If the stored owner differs from `userId` (or there is none yet),
 * everything of the previous owner is cleared and the new id is stored. Returns true when stored
 * data was actually removed, so the caller can reload and drop what it held in memory; a first
 * sign-in with nothing stored just records the owner.
 */
export async function syncUserData({
  storage,
  caches,
  userId,
}: {
  storage: StorageLike
  caches?: CachesLike | undefined
  userId: string
}): Promise<boolean> {
  if (storage.getItem(USER_ID_KEY) === userId) return false
  const removed = await clearUserData({ storage, caches, keepPrefix: SESSION_KEY_PREFIX })
  storage.setItem(USER_ID_KEY, userId)
  return removed > 0
}

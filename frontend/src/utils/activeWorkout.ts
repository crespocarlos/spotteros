// The workout in progress, stored under the block's own key (the schedule title) so a new block
// starts clean. `{ day, startedAt }` is written on Start and read on load with no ticked exercise
// required; the ticks themselves stay in the block key as before.
import { readJson, removeKey, writeJson } from './storage'

export interface ActiveWorkout {
  day: number
  startedAt: number
  /** The one id this workout is saved under: a retry or a reload sends the same one. */
  clientId?: string
}

/** A timer older than this is not resumed silently (it covers a full night's sleep). */
export const MAX_TIMER_RESUME_AGE_MS = 8 * 60 * 60 * 1000

const activeKey = (storageKey: string): string => `${storageKey}::active`

const isActiveWorkout = (raw: unknown): raw is ActiveWorkout => {
  if (typeof raw !== 'object' || raw === null) return false
  const { day, startedAt, clientId } = raw as Record<string, unknown>
  return (
    Number.isInteger(day) &&
    typeof startedAt === 'number' &&
    Number.isFinite(startedAt) &&
    (clientId === undefined || typeof clientId === 'string')
  )
}

export const readActiveWorkout = (storageKey: string): ActiveWorkout | null => {
  const raw = readJson(activeKey(storageKey), isActiveWorkout)
  return raw
    ? {
        day: raw.day,
        startedAt: raw.startedAt,
        ...(raw.clientId ? { clientId: raw.clientId } : {}),
      }
    : null
}

export const writeActiveWorkout = (storageKey: string, value: ActiveWorkout): void =>
  writeJson(activeKey(storageKey), value)

export const clearActiveWorkout = (storageKey: string): void => removeKey(activeKey(storageKey))

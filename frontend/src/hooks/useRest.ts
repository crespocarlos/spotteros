import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { beep, unlockAudio } from '../utils/beep'
import { readJson, removeKey, writeJson } from '../utils/storage'

const TICK_MS = 250
/** How long the "rest over" bar stays up when nobody taps it. */
const DONE_VISIBLE_MS = 8000

interface StoredRest {
  restEndsAt: number
  total: number
  /** The exercise whose tick started this rest, so unticking it can cancel the rest. */
  exerciseKey?: string
}

/** Where a block's running rest is stored. */
export const restStorageKey = (storageKey: string): string => `${storageKey}::rest`

const isStoredRest = (raw: unknown): raw is StoredRest => {
  if (typeof raw !== 'object' || raw === null) return false
  const { restEndsAt, total, exerciseKey } = raw as Record<string, unknown>
  return (
    typeof restEndsAt === 'number' &&
    typeof total === 'number' &&
    (exerciseKey === undefined || typeof exerciseKey === 'string')
  )
}

const read = (storageKey: string): StoredRest | null => {
  const raw = readJson(restStorageKey(storageKey), isStoredRest)
  // A rest that ended while the app was closed is gone: no late beep after a reload.
  return raw && raw.restEndsAt > Date.now() ? raw : null
}

const write = (storageKey: string, value: StoredRest | null): void => {
  if (value) writeJson(restStorageKey(storageKey), value)
  else removeKey(restStorageKey(storageKey))
}

/** Whole seconds left, rounded up. */
const secondsLeft = (rest: StoredRest | null): number =>
  rest ? Math.max(0, Math.ceil((rest.restEndsAt - Date.now()) / 1000)) : 0

const alertEnd = (): void => {
  beep()
  // iOS has no navigator.vibrate; the pulse on the bar is the signal that is always there.
  if (typeof navigator.vibrate === 'function') navigator.vibrate(200)
}

export interface RestApi {
  /** Seconds left (rounded up), or null when no rest is running. */
  remaining: number | null
  total: number
  /** The rest reached zero and the bar is still showing. */
  done: boolean
  /** `exerciseKey` names the exercise whose tick started it (see `cancelFor`). */
  start: (seconds: number, exerciseKey?: string) => void
  addTime: (seconds: number) => void
  /** End the rest without touching audio (a workout ending, a block change). */
  skip: () => void
  /** The person's own Skip or Dismiss tap: ends the rest and keeps the audio unlocked. */
  dismiss: () => void
  /** Unticking an exercise cancels (or hides) the rest it started, and only that one. */
  cancelFor: (exerciseKey: string) => void
}

/**
 * One rest at a time. It stores `restEndsAt` (a timestamp) under the block's key, so a reload or a
 * background tab shows the true remainder. `start` must run inside a user tap (it unlocks audio).
 * The component re-renders only when the whole-second remainder changes, although the end is
 * checked every 250 ms.
 */
export const useRest = (storageKey: string): RestApi => {
  const [rest, setRest] = useState<StoredRest | null>(() => read(storageKey))
  const [left, setLeft] = useState(() => secondsLeft(rest))
  const [done, setDone] = useState(false)
  const firedRef = useRef(false)
  const restRef = useRef(rest)
  restRef.current = rest

  useEffect(() => {
    const next = read(storageKey)
    setRest(next)
    setLeft(secondsLeft(next))
    setDone(false)
  }, [storageKey])

  const finish = useCallback((): void => {
    if (firedRef.current) return
    firedRef.current = true
    write(storageKey, null)
    setDone(true)
    alertEnd()
  }, [storageKey])

  useEffect(() => {
    if (!rest) return
    firedRef.current = false
    const check = (): void => {
      setLeft(secondsLeft(rest))
      if (Date.now() >= rest.restEndsAt) finish()
    }
    check()
    const id = setInterval(check, TICK_MS)
    document.addEventListener('visibilitychange', check)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', check)
    }
  }, [rest, finish])

  useEffect(() => {
    if (!done) return
    const id = setTimeout(() => {
      setDone(false)
      setRest(null)
    }, DONE_VISIBLE_MS)
    return () => clearTimeout(id)
  }, [done])

  const start = useCallback(
    (seconds: number, exerciseKey?: string): void => {
      unlockAudio()
      const next: StoredRest = {
        restEndsAt: Date.now() + seconds * 1000,
        total: seconds,
        ...(exerciseKey !== undefined ? { exerciseKey } : {}),
      }
      write(storageKey, next)
      setDone(false)
      setLeft(secondsLeft(next))
      setRest(next)
    },
    [storageKey],
  )

  const addTime = useCallback(
    (seconds: number): void => {
      unlockAudio()
      setRest((prev) => {
        if (!prev) return prev
        // After the beep the old end is in the past: count the extra time from now.
        const next = {
          ...prev,
          restEndsAt: Math.max(prev.restEndsAt, Date.now()) + seconds * 1000,
          total: prev.total + seconds,
        }
        write(storageKey, next)
        return next
      })
      setDone(false)
    },
    [storageKey],
  )

  const skip = useCallback((): void => {
    write(storageKey, null)
    firedRef.current = true
    setDone(false)
    setRest(null)
  }, [storageKey])

  const dismiss = useCallback((): void => {
    unlockAudio()
    skip()
  }, [skip])

  const cancelFor = useCallback(
    (exerciseKey: string): void => {
      const current = restRef.current
      // Also hides a rest that already finished and is still showing its "Rest over" bar.
      if (current?.exerciseKey === exerciseKey) skip()
    },
    [skip],
  )

  return {
    remaining: rest ? left : null,
    total: rest?.total ?? 0,
    done,
    start,
    addTime,
    skip,
    dismiss,
    cancelFor,
  }
}

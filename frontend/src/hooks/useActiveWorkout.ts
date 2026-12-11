import { useEffect, useRef, useState } from 'preact/hooks'
import type { AuthData } from '../auth'
import { type DataFailure, data, newClientId } from '../data'
import { logger } from '../logger'
import { adoptEntry, hasEntry, onPopped, pushEntry, releaseEntry } from '../nav'
import { openSheet } from '../sheets'
import type { Schedule, SessionRow } from '../types'
import { updateGate } from '../updateGate'
import {
  type ActiveWorkout,
  clearActiveWorkout,
  MAX_TIMER_RESUME_AGE_MS,
  readActiveWorkout,
  writeActiveWorkout,
} from '../utils/activeWorkout'
import { buildExerciseKey } from '../utils/buildExerciseKey'
import { exerciseKeys, exerciseKeysNow } from '../utils/exerciseKeys'
import { readDoneIndexes, readExerciseTimestamps } from '../utils/readExerciseTimestamps'
import { recordsStore } from '../utils/recordsStore'
import { keysWithSets, payloadSets } from '../utils/setEntries'
import { setsStore } from '../utils/setsStore'
import { isRecord, readJson, removeKey, writeJson } from '../utils/storage'
import type { WeekAdjustment } from '../utils/weekAdjust'
import type { AuthState } from './useAuthSession'
import { recordNamesNow } from './useRecords'
import { restStorageKey } from './useRest'
import { useToast } from './useToast'
import { useWakeLock } from './useWakeLock'

/**
 * The global timer key of earlier builds (it arrives under this name through `migrateStorageKeys`): read once to
 * carry a workout in progress over. Remove this carry-over (and the tick-based day detection below) in the next
 * major, with `migrateStorageKeys`.
 */
const LEGACY_TIMER_KEY = 'spotter_timer_started_at'

interface Options {
  auth: AuthData | null
  authState: AuthState
  schedule: Schedule | null
  storageKey: string
  /** This week's set adjustment (`useAppData`), pinned in the `::active` record at Start. Default: none. */
  weekAdjustment?: WeekAdjustment
  /** Reload the whole history; the caller runs it in the background and never waits for it. */
  fetchLog: () => Promise<void>
  handleFailure: (failure: DataFailure) => boolean
  /** Show a workout that was just saved without asking the server again. */
  addSession: (row: SessionRow) => void
  /** Show an effort rated on this device. */
  setEffort: (sessionId: number, effort: number | null) => void
  /**
   * The workout screen is the one on screen. The workout's Back handler and its history entry
   * exist only then: on any other screen (the profile form, a blocked account) Back is not trapped.
   */
  planVisible?: boolean
  /** The workout ended (saved, cancelled or discarded). */
  onEnd?: () => void
}

/**
 * One key per exercise, null where an exercise without an id could not be resolved because the id
 * map could not load (offline, a stale chunk). Such an exercise gets no sets and no `exercises_done`
 * entry rather than a key of a second family that would split its history.
 */
const keysFor = async (
  exercises: Schedule['days'][number]['exercises'],
): Promise<(string | null)[]> => {
  const now = exerciseKeysNow(exercises)
  if (now) return now
  try {
    return await exerciseKeys(exercises)
  } catch (error) {
    logger.warn('keys', error)
    return exercises.map((e) => e.id || null)
  }
}

const isPositiveNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

export const useActiveWorkout = ({
  auth,
  authState,
  schedule,
  storageKey,
  weekAdjustment = 'none',
  fetchLog,
  handleFailure,
  addSession,
  setEffort,
  planVisible = true,
  onEnd,
}: Options) => {
  const [activeDay, setActiveDay] = useState<number | null>(null)
  const [startedAt, setStartedAt] = useState<number | null>(null)
  // True from the moment Done is sent until the server answers: the button is disabled meanwhile.
  const [saving, setSaving] = useState(false)
  const { toast, flash, dismiss: dismissToast, hold: holdToast } = useToast()
  useWakeLock(startedAt !== null)
  const activeDayRef = useRef<number | null>(null)
  const startedAtRef = useRef<number | null>(null)
  const savingRef = useRef(false)
  // The one id this workout is saved under (made at Start, kept with the `::active` record).
  const clientIdRef = useRef<string | null>(null)
  // The week's set adjustment pinned at Start and kept with the `::active` record (absent: none).
  const adjustmentRef = useRef<WeekAdjustment | undefined>(undefined)
  // The one history entry the workout owns (set on Start, or adopted after a reload).
  const entryRef = useRef<number | null>(null)
  const restoredKeyRef = useRef<string | null>(null)

  const planVisibleRef = useRef(planVisible)

  activeDayRef.current = activeDay
  startedAtRef.current = startedAt
  planVisibleRef.current = planVisible

  // The workout's entry and the subscription that tells it Back removed that entry (nav.ts).
  const unsubscribeRef = useRef<(() => void) | null>(null)
  const poppedRef = useRef(() => {})
  const track = (token: number): void => {
    unsubscribeRef.current?.()
    entryRef.current = token
    unsubscribeRef.current = onPopped(token, () => poppedRef.current())
  }
  const claimEntry = (): void => {
    if (entryRef.current !== null && hasEntry(entryRef.current)) return
    track(pushEntry({ workoutActive: true }))
  }
  const releaseOwnEntry = (): void => {
    unsubscribeRef.current?.()
    unsubscribeRef.current = null
    if (entryRef.current === null) return
    releaseEntry(entryRef.current)
    entryRef.current = null
  }

  // Back removed the workout's entry. A sheet's own Back leaves the workout entry in place, so this
  // only runs for Back during a workout. Nothing is cleared: the entry goes back and the person
  // chooses in the "End workout?" sheet.
  poppedRef.current = (): void => {
    unsubscribeRef.current = null
    entryRef.current = null
    if (activeDayRef.current === null) return
    // Not on the workout screen: nothing draws the sheet, so Back is not ours. The entry is
    // claimed again when the screen returns (the effect below).
    if (!planVisibleRef.current) return
    claimEntry()
    openSheet('endWorkout', {
      onSave: () => saveRef.current(),
      onDiscard: () => {
        if (activeDayRef.current !== null) resetRef.current(activeDayRef.current)
      },
    })
  }
  useEffect(() => () => unsubscribeRef.current?.(), [])

  // Whether a workout is running, for the update gate (updateGate.ts). The restore below reports it the
  // first time; this follows Start and the end of a workout, and the plan coming back (after a form, or a
  // sign-out and sign-in with the workout still on screen). Off the plan App.tsx reports instead. Declared before the restore, so on
  // the first showing the restore's own report is the last one.
  useEffect(() => {
    if (!planVisible || restoredKeyRef.current === null) return
    updateGate.setWorkout(activeDay !== null ? 'active' : 'idle')
  }, [planVisible, activeDay])

  // Back on the workout screen with a workout still running and no entry (Back fell through while
  // another screen was showing): the workout owns one entry again, never two.
  useEffect(() => {
    if (!planVisible || activeDayRef.current === null) return
    claimEntry()
  }, [planVisible])

  // Everything that ends a workout under `key`: the day and timer go, the stored records go, and
  // the workout gives its history entry back.
  const endWorkoutFor = (key: string): void => {
    setActiveDay(null)
    setStartedAt(null)
    clearActiveWorkout(key)
    removeKey(restStorageKey(key))
    setsStore.clear(key)
    recordsStore.clear(key)
    clientIdRef.current = null
    releaseOwnEntry()
    dismissToast()
  }

  // Restore the active day and timer from what Start stored; no ticked exercise is needed.
  useEffect(() => {
    if (authState !== 'authenticated' || !schedule || !storageKey || !planVisible) return
    if (restoredKeyRef.current === storageKey) return
    const previousKey = restoredKeyRef.current
    restoredKeyRef.current = storageKey
    // The plan changed under a workout in progress (the saved copy was replaced by a new block):
    // that workout belongs to the old block, so it ends there and its records go.
    if (previousKey !== null && (activeDayRef.current !== null || startedAtRef.current !== null)) {
      endWorkoutFor(previousKey)
    }
    const stored = readActiveWorkout(storageKey)
    clientIdRef.current = stored?.clientId ?? null
    adjustmentRef.current = stored?.adjustment
    let day: number | null = null
    let start: number | null = null
    if (stored && stored.day < schedule.days.length) {
      day = stored.day
      start = stored.startedAt
    } else {
      // A workout begun by an earlier build: the day comes from the ticks, the timer from its key.
      const saved = readJson(storageKey, isRecord) ?? {}
      const found = schedule.days.findIndex((d, i) =>
        d.exercises.some((_, j) => saved[buildExerciseKey(i, j)]),
      )
      if (found >= 0) day = found
      const legacy = readJson(LEGACY_TIMER_KEY, isPositiveNumber)
      if (legacy !== null) start = legacy
    }
    removeKey(LEGACY_TIMER_KEY)
    if (day === null) {
      updateGate.setWorkout('idle')
      return
    }
    updateGate.setWorkout('active')
    const restoredDay = day
    // A workout stored before ids existed gets its one id now.
    clientIdRef.current ??= newClientId()
    setActiveDay(restoredDay)
    // The browser kept the entry across the reload: count it instead of pushing another.
    track(adoptEntry())
    if (start !== null && Date.now() - start >= MAX_TIMER_RESUME_AGE_MS) {
      // Too old to trust: ask, never clear silently. Dismissing keeps the workout (Resume).
      const resume = (): void => {
        const now = Date.now()
        setStartedAt(now)
        writeActiveWorkout(storageKey, activeRecord(restoredDay, now))
      }
      openSheet(
        'staleWorkout',
        {
          dayTitle: schedule.days[restoredDay]?.title ?? '',
          startedAt: start,
          onResume: resume,
          onDiscard: () => resetRef.current(restoredDay),
        },
        resume,
      )
      return
    }
    const now = start !== null && start <= Date.now() ? start : Date.now()
    setStartedAt(now)
    writeActiveWorkout(storageKey, activeRecord(restoredDay, now))
  }, [authState, schedule, storageKey, planVisible])

  const activeRecord = (day: number, startedAtMs: number): ActiveWorkout => ({
    day,
    startedAt: startedAtMs,
    ...(clientIdRef.current ? { clientId: clientIdRef.current } : {}),
    ...(adjustmentRef.current ? { adjustment: adjustmentRef.current } : {}),
  })

  const clearDayStorage = (dayIdx: number): void => {
    if (!schedule) return
    const saved = readJson(storageKey, isRecord) ?? {}
    schedule.days[dayIdx]?.exercises.forEach((_, j) => {
      delete saved[buildExerciseKey(dayIdx, j)]
    })
    writeJson(storageKey, saved)
  }

  const handleStart = (idx: number): void => {
    dismissToast()
    const now = Date.now()
    setActiveDay(idx)
    setStartedAt(now)
    clientIdRef.current = newClientId()
    adjustmentRef.current = weekAdjustment
    writeActiveWorkout(storageKey, activeRecord(idx, now))
    // Load the id map now, so Done never waits for it.
    void keysFor(schedule?.days[idx]?.exercises ?? [])
    claimEntry()
  }

  const afterSave = (what: string, step: () => void): void => {
    try {
      step()
    } catch (error) {
      console.error(`The workout was saved, but could not ${what}`, error)
    }
  }

  const handleDone = async (
    dayTitle: string,
    durationSeconds: number,
    withoutSets = false,
  ): Promise<void> => {
    if (!schedule || savingRef.current) return
    savingRef.current = true
    setSaving(true)
    const capturedDayIdx = activeDay
    const capturedExercises =
      capturedDayIdx !== null ? (schedule.days[capturedDayIdx]?.exercises ?? []) : []
    const startedMs = startedAtRef.current
    clientIdRef.current ??= newClientId()
    const clientId = clientIdRef.current
    const exercise_end_at =
      capturedDayIdx !== null
        ? readExerciseTimestamps(storageKey, capturedDayIdx, capturedExercises)
        : {}
    // Retry belongs to this workout: after it ended or another day started, it does nothing.
    const retry = {
      label: 'Retry',
      run: () => {
        if (capturedDayIdx === null || activeDayRef.current !== capturedDayIdx) return
        void handleDoneRef.current(dayTitle, durationSeconds, withoutSets)
      },
    }
    const saveWithoutSets = {
      label: 'Save without sets',
      run: () => {
        if (capturedDayIdx === null || activeDayRef.current !== capturedDayIdx) return
        void handleDoneRef.current(dayTitle, durationSeconds, true)
      },
    }

    try {
      // The workout is cleared only after the server has it, so a failed save (no signal, the
      // sign-in service down, an expired session) loses nothing and the person can retry. Only the
      // insert is inside this try: a failure in a step after it must never offer a second insert.
      const keys = exerciseKeysNow(capturedExercises) ?? (await keysFor(capturedExercises))
      const doneIdx =
        capturedDayIdx !== null
          ? readDoneIndexes(storageKey, capturedDayIdx, capturedExercises)
          : []
      setsStore.bind(storageKey)
      const drafted =
        capturedDayIdx !== null
          ? capturedExercises.map((_, i) => ({
              key: keys[i] ?? '',
              row: setsStore.get(buildExerciseKey(capturedDayIdx, i)),
            }))
          : []
      // Done is an exercise that is ticked or has at least one confirmed set.
      const withSets = keysWithSets(drafted)
      const doneKeys = new Set<string>()
      capturedExercises.forEach((_, i) => {
        const key = keys[i]
        if (key && (doneIdx.includes(i) || withSets.has(key))) doneKeys.add(key)
      })
      const exercises_done = [...doneKeys]
      const sets = withoutSets ? [] : payloadSets(drafted)
      const keyless = capturedExercises.some(
        (_, i) => !keys[i] && drafted[i]?.row.some((e) => e?.done),
      )
      const started_at = startedMs !== null ? new Date(startedMs).toISOString() : undefined
      // The personal records these sets set, against the earlier bests read at Start: for the summary.
      const records = withoutSets
        ? []
        : recordNamesNow(
            storageKey,
            drafted.map((d, i) => ({ ...d, name: capturedExercises[i]?.name ?? '' })),
          )
      let res: Awaited<ReturnType<typeof data.logSession>>
      try {
        res = await data.logSession({
          workout: schedule.title,
          day: dayTitle,
          duration_seconds: durationSeconds,
          exercise_end_at,
          client_id: clientId,
          ...(started_at ? { started_at } : {}),
          ...(schedule.block_id !== undefined ? { block_id: schedule.block_id } : {}),
          exercises_done,
          sets,
        })
      } catch (error) {
        logger.error('save', error)
        flash('Failed to save the workout — it is still here', retry)
        return
      }
      if (!res.ok) {
        if (res.error.kind === 'sets_conflict') {
          flash('This workout could not be saved as is. Save without sets?', saveWithoutSets)
        } else if (handleFailure(res.error)) {
          flash('Could not save yet — your workout is still here', retry)
        } else if (res.error.kind === 'offline') {
          flash('No connection — workout not saved, it is still here', retry)
        } else {
          flash('Failed to save the workout — it is still here', retry)
        }
        return
      }
      const sessionId = res.data.id
      // Saved. Each step below is on its own: one that throws is logged and the rest still run.
      afterSave('show the saved workout', () =>
        // The row as the server will have it, except `logged_at` (the device clock until the next
        // refetch replaces it).
        addSession({
          id: sessionId,
          workout: schedule.title,
          day: dayTitle,
          duration_seconds: Math.max(0, Math.round(durationSeconds)),
          logged_at: new Date().toISOString(),
          effort: null,
          user_id: auth?.user.id ?? null,
          exercise_end_at: Object.keys(exercise_end_at).length > 0 ? exercise_end_at : null,
          started_at: started_at ?? null,
          block_id: schedule.block_id ?? null,
          exercises_done,
          client_id: clientId,
        }),
      )
      afterSave('clear the ticks', () => {
        if (capturedDayIdx !== null) clearDayStorage(capturedDayIdx)
      })
      afterSave('end the workout', endWorkout)
      afterSave('dismiss the toast', dismissToast)
      if (res.data.created === false)
        afterSave('say the earlier save was kept', () => flash('Your earlier save was kept'))
      else if (keyless && !withoutSets) {
        afterSave('say sets were left out', () =>
          flash('Workout saved. Some sets could not be saved without a connection.'),
        )
      }
      afterSave('open the effort prompt', () =>
        openSheet('effort', {
          sessionId,
          summary: {
            minutes: Math.round(durationSeconds / 60),
            done: Object.keys(exercise_end_at).length,
            total: capturedExercises.length,
            ...(records.length > 0 ? { records } : {}),
          },
          onRate: (id, effort) => void rateRef.current(id, effort),
        }),
      )
      // The full history comes back in the background; a failure there changes nothing.
      afterSave('refresh the history', () => void fetchLog().catch(() => {}))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  const handleDoneRef = useRef(handleDone)
  handleDoneRef.current = handleDone

  // Everything that ends this block's workout (see `endWorkoutFor`), plus the rest bar.
  const endWorkout = (): void => {
    endWorkoutFor(storageKey)
    onEnd?.()
  }

  const handleReset = (dayIdx: number): void => {
    clearDayStorage(dayIdx)
    endWorkout()
  }
  // The popstate listener is bound once; the ref keeps it calling the latest handleReset, not the first render's.
  const resetRef = useRef(handleReset)
  resetRef.current = handleReset
  // "Save what I did" in the End workout sheet: the existing finish flow with the ticks so far.
  const saveRef = useRef(() => {})
  saveRef.current = () => {
    const day = activeDay !== null ? schedule?.days[activeDay] : undefined
    if (!day || startedAt === null) return
    void handleDone(day.title, Math.round((Date.now() - startedAt) / 1000))
  }

  const handleRate = async (sessionId: number, effort: number | null): Promise<void> => {
    if (!auth) return
    const res = await data.rateSession(sessionId, effort)
    if (!res.ok) {
      // Effort is optional: a failure (offline, the 24-hour window) is not worth a message.
      handleFailure(res.error)
      return
    }
    setEffort(sessionId, effort ?? null)
  }

  const rateRef = useRef(handleRate)
  rateRef.current = handleRate

  return {
    activeDay,
    startedAt,
    saving,
    toast,
    flash,
    dismissToast,
    holdToast,
    handleStart,
    handleDone,
    handleReset,
    handleRate,
  }
}

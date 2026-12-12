import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { type AuthData, signOut } from '../auth'
import { type DataFailure, data } from '../data'
import { logger } from '../logger'
import type { EnrollmentState, Profile, Schedule, SessionRow } from '../types'
import { readActiveWorkout } from '../utils/activeWorkout'
import { localDate, localToday } from '../utils/dates'
import { buildLog } from '../utils/statsUtils'
import { readText } from '../utils/storage'
import { hasStoredSession, USER_ID_KEY } from '../utils/userData'
import { applyWeekAdjustment, type WeekAdjustment, weekAdjustment } from '../utils/weekAdjust'
import { applySetsMultiplier, blockWeek } from '../utils/weekPlan'
import { failureAction } from './failureAction'
import type { AuthState } from './useAuthSession'

/** The device storage key of a block: from its title, so it changes with each block. */
const blockStorageKey = (title: string): string => title.replace(/\s+/g, '_').toLowerCase()

/**
 * What sets the sets shown. With a workout running in this block: its start day (a workout that runs
 * past midnight into the next week, or past the block's end, keeps its sets) and the adjustment pinned
 * at its Start (none in a record written before it). Else today, and no pinned adjustment.
 */
const prescription = (schedule: Schedule): { day: string; pinned: WeekAdjustment | null } => {
  const active = readActiveWorkout(blockStorageKey(schedule.title))
  if (!active) return { day: localToday(), pinned: null }
  return {
    day: localDate(new Date(active.startedAt).toISOString()),
    pinned: active.adjustment ?? 'none',
  }
}

/**
 * The plan saved on this device, read before the session is known: `spotter_user_id` names the
 * person the stored data belongs to (it is cleared on sign-out and when another person signs in).
 */
const readOwnCachedSchedule = (): { owner: string; schedule: Schedule } | null => {
  try {
    const owner = readText(USER_ID_KEY)
    const schedule = owner ? data.readCachedSchedule(owner) : null
    return owner && schedule ? { owner, schedule } : null
  } catch (error) {
    logger.warn('plan-cache', error)
    return null
  }
}

const storedSessionExists = (): boolean => {
  try {
    return hasStoredSession(localStorage)
  } catch (error) {
    logger.warn('session', error)
    return false
  }
}

/**
 * Rows from the server plus what only this device knows: a session added locally that the response
 * does not have yet (it was requested before the insert) and an effort rated locally that the
 * server row still lacks.
 */
const mergeSessions = (
  local: SessionRow[],
  server: SessionRow[],
  rated: ReadonlyMap<number, number | null>,
): SessionRow[] => {
  const ids = new Set(server.map((s) => s.id))
  const merged = server.map((s) =>
    s.effort === null && rated.get(s.id) != null ? { ...s, effort: rated.get(s.id) ?? null } : s,
  )
  for (const s of local) if (!ids.has(s.id)) merged.push(s)
  return merged
}

export interface AppData {
  enrollmentState: EnrollmentState | null
  enrollmentFetchError: boolean
  /** While the waiting screen is on show: the last background check could not reach the server. */
  enrollmentUnreachable: boolean
  // undefined = not yet fetched; null = fetched, no stored profile; object = the saved profile
  profile: Profile | null | undefined
  preferencesFetchError: boolean
  schedule: Schedule | null
  /** False while the plan on screen is the saved copy and the server has not answered yet. */
  planConfirmed: boolean
  /**
   * The local day (`localToday`) the server last sent the schedule; null while the latest answer is the
   * device copy served offline, an error, or pending. A PWA resumed days later still holds an older day.
   */
  scheduleServerDay: string | null
  scheduleFetchError: boolean
  scheduleNotFound: boolean
  /** The saved block is a newer schedule version than this app reads: the app must update. */
  scheduleTooNew: boolean
  storageKey: string
  /** The day the block's week (its sets, its deload) is read for: the running workout's start day, else today. */
  weekDay: string
  /** How the sets of `weekDay`'s week were adjusted from the week before (`utils/weekAdjust.ts`), already in `schedule`. */
  weekAdjustment: WeekAdjustment
  sessions: SessionRow[]
  /** Show an effort rated on this device; a later history answer cannot take it back. */
  setEffort: (sessionId: number, effort: number | null) => void
  /** The history has been read at least once (the counts and "next up" need it). */
  sessionsReady: boolean
  sessionsFetchError: boolean
  retrySessions: () => void
  addSession: (row: SessionRow) => void
  log: Record<string, number>
  logLastDone: Record<string, string>
  fetchLog: () => Promise<void>
  handleFailure: (failure: DataFailure) => boolean
  // Retry actions, each resets what its screen shows and bumps the counter its effect depends on.
  retryAfterAuthUnavailable: () => void
  retryEnrollment: () => void
  /** The person asked: two failures in a row on the waiting screen end in the connection screen. */
  checkEnrollmentAgain: () => void
  /** The waiting screen's timer: a failure keeps the screen and only shows a notice. */
  pollEnrollment: () => void
  retryPreferences: () => void
  reloadProfile: () => void
  retrySchedule: () => void
  checkScheduleAgain: () => void
  reloadPlan: () => void
  /** Plan loads whose swaps could not be read and had no copy on the device: each one shows a toast. */
  swapsFailed: number
}

export const useAppData = (
  auth: AuthData | null,
  authState: AuthState,
  showPreferencesForm: boolean,
  setAuthUnavailable: (value: boolean) => void,
): AppData => {
  const [sessions, setSessions] = useState<SessionRow[]>([])
  const [sessionsReady, setSessionsReady] = useState(false)
  const [sessionsFetchError, setSessionsFetchError] = useState(false)
  const [sessionsRetry, setSessionsRetry] = useState(0)
  const sessionsReadyRef = useRef(false)
  // Each history request gets the next number; only the newest one may change the list.
  const logSeq = useRef(0)
  const ratedRef = useRef(new Map<number, number | null>())
  const sessionsOwner = useRef<string | null>(null)
  const [enrollmentState, setEnrollmentState] = useState<EnrollmentState | null>(null)
  const [enrollmentFetchError, setEnrollmentFetchError] = useState(false)
  const [enrollmentRetry, setEnrollmentRetry] = useState(0)
  const [enrollmentUnreachable, setEnrollmentUnreachable] = useState(false)
  // How the next enrollment request was asked for, and how many asked-for ones failed in a row.
  const manualCheck = useRef(false)
  const manualFailures = useRef(0)
  const holdingNow = useRef(false)
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined)
  const [preferencesFetchError, setPreferencesFetchError] = useState(false)
  // The last schedule saved on this device for this person (see data.ts), shown at once while the
  // fresh one loads.
  const [cached] = useState(readOwnCachedSchedule)
  const [rawSchedule, setSchedule] = useState<Schedule | null>(cached?.schedule ?? null)
  // Whose plan `rawSchedule` is. The device's own saved plan until the sign-in says otherwise.
  const [scheduleOwner, setScheduleOwner] = useState<string | null>(cached?.owner ?? null)
  const [scheduleAnswered, setScheduleAnswered] = useState(false)
  const [scheduleServerDay, setScheduleServerDay] = useState<string | null>(null)
  const [hadStoredSession] = useState(storedSessionExists)
  // Derived on every render, never in an effect after paint: another person's plan is not drawn,
  // not even for one frame, and no saved plan is drawn when there is no session to confirm.
  const foreign = auth !== null && scheduleOwner !== null && scheduleOwner !== auth.user.id
  const unconfirmedNoSession = authState === 'checking' && !hadStoredSession
  const shown = foreign || unconfirmedNoSession ? null : rawSchedule
  // The week's sets, applied on read (`utils/weekPlan.ts`) for the running workout's start day, else
  // today, then adjusted from how the week before went (`utils/weekAdjust.ts`); keyed on the multiplier
  // and the adjustment, not the day or the history, so the schedule object changes only when the
  // prescription does. The key comes from the saved title, never from the scaled schedule. `weekDay` is
  // returned so the week line, the adjustment line and the suggested weight read the same week. A
  // running workout keeps the adjustment it started with; otherwise none until the history has been
  // read, so the card never shows the planned sets and then one fewer.
  const current = shown ? prescription(shown) : null
  const weekDay = current?.day ?? localToday()
  const week = shown ? blockWeek(shown, weekDay) : null
  const setsMultiplier = week?.setsMultiplier ?? 1
  const adjustment: WeekAdjustment =
    current?.pinned ??
    (shown && sessionsReady ? weekAdjustment({ schedule: shown, sessions, week }) : 'none')
  const schedule = useMemo(
    () =>
      shown ? applyWeekAdjustment(applySetsMultiplier(shown, setsMultiplier), adjustment) : null,
    [shown, setsMultiplier, adjustment],
  )
  const planConfirmed = scheduleAnswered || schedule === null
  const [scheduleFetchError, setScheduleFetchError] = useState(false)
  const [scheduleNotFound, setScheduleNotFound] = useState(false)
  const [scheduleTooNew, setScheduleTooNew] = useState(false)
  const [scheduleRetry, setScheduleRetry] = useState(0)
  const [swapsFailed, setSwapsFailed] = useState(0)
  const storageKey = useMemo(() => (schedule ? blockStorageKey(schedule.title) : ''), [schedule])

  // One place for what a data problem means, for every call in data.ts (which has already
  // refreshed the session once when the token was rejected). Returns true when the failure was one
  // the app has handled, so the caller stops. What each kind means is in `failureAction`.
  const handleFailure = useCallback(
    (failure: DataFailure): boolean => {
      const action = failureAction(failure)
      switch (action) {
        case 'sign_out':
          void signOut({ clearData: false }).then(() => location.reload())
          return true
        case 'unavailable':
          setAuthUnavailable(true)
          return true
        case 'not_enrolled':
        case 'email_not_verified':
        case 'account_conflict':
          setEnrollmentState({ state: 'unknown', reason: action })
          return true
        case 'removed':
          setEnrollmentState({ state: 'removed' })
          return true
        default:
          return false
      }
    },
    [setAuthUnavailable],
  )

  // The whole history, oldest first (loadSessions pages it). The counts and the last-done dates
  // are derived from it, so a session added locally updates them without another request.
  const fetchLog = useCallback(async () => {
    const seq = ++logSeq.current
    const res = await data.loadSessions()
    // A newer request started meanwhile: this answer is older than what the screen may already show.
    if (seq !== logSeq.current) return
    if (!res.ok) {
      // Offline or a server error: keep what is shown. A sign-in or enrollment problem has a screen.
      // Only the first read reports it (a later refetch in the background stays silent).
      if (!handleFailure(res.error) && !sessionsReadyRef.current) setSessionsFetchError(true)
      return
    }
    sessionsReadyRef.current = true
    setSessionsFetchError(false)
    setSessionsReady(true)
    setSessions((prev) => mergeSessions(prev, res.data.sessions, ratedRef.current))
  }, [handleFailure])

  const setEffort = useCallback((sessionId: number, effort: number | null): void => {
    ratedRef.current.set(sessionId, effort)
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? { ...s, effort } : s)))
  }, [])

  const addSession = useCallback((row: SessionRow): void => {
    setSessions((prev) => [...prev, row])
  }, [])

  const scheduleTitle = schedule?.title ?? ''
  const { log, logLastDone } = useMemo(() => {
    const counts: Record<string, number> = {}
    const lastDone: Record<string, string> = {}
    for (const [key, entry] of Object.entries(buildLog(sessions)[scheduleTitle] ?? {})) {
      counts[key] = entry.count
      if (entry.last_done) lastDone[key] = entry.last_done
    }
    return { log: counts, logLastDone: lastDone }
  }, [sessions, scheduleTitle])

  // The three first requests start together once the person is known (not one after the other),
  // keyed on the person: a refreshed token changes `auth` but must not refetch anything.
  const userId = auth?.user.id ?? null
  const isAuthenticated = authState === 'authenticated' && userId !== null

  useEffect(() => {
    if (!isAuthenticated) return
    if (sessionsOwner.current !== userId) {
      // Another person: nothing of the previous history or its local ratings may be merged in.
      if (sessionsOwner.current !== null) {
        setSessions([])
        setSessionsReady(false)
        sessionsReadyRef.current = false
      }
      sessionsOwner.current = userId
      ratedRef.current.clear()
    }
    void sessionsRetry
    void fetchLog()
  }, [isAuthenticated, userId, sessionsRetry, fetchLog])

  useEffect(() => {
    if (!isAuthenticated) return
    setEnrollmentFetchError(false)
    let active = true
    const manual = manualCheck.current
    manualCheck.current = false
    void data.loadEnrollment().then((res) => {
      if (!active) return
      if (!res.ok) {
        if (handleFailure(res.error)) return
        if (!holdingNow.current) {
          setEnrollmentFetchError(true)
          return
        }
        // The waiting screen stays (a new person whose block is being built must not be ejected by
        // one dropped request); only a second failed Check again in a row ends in the error screen.
        setEnrollmentUnreachable(true)
        if (manual) manualFailures.current += 1
        if (manualFailures.current >= 2) setEnrollmentFetchError(true)
        return
      }
      manualFailures.current = 0
      setEnrollmentUnreachable(false)
      const next = res.data
      setEnrollmentState((prev) => {
        if (
          prev?.state === next.state &&
          prev?.name === next.name &&
          prev?.holdingSubState === next.holdingSubState &&
          prev?.incompletePreferences === next.incompletePreferences &&
          prev?.profileIncomplete === next.profileIncomplete &&
          prev?.equipmentOutdated === next.equipmentOutdated
        ) {
          return prev
        }
        return next
      })
    })
    return () => {
      active = false
    }
  }, [isAuthenticated, userId, enrollmentRetry, handleFailure])

  holdingNow.current = enrollmentState?.state === 'preferences_holding'
  const isPreferencesHoldingError =
    enrollmentState?.state === 'preferences_holding' &&
    (enrollmentState.holdingSubState === 'error' ||
      enrollmentState.holdingSubState === 'escalated_timeout')

  useEffect(() => {
    if (!auth) return
    if (
      enrollmentState?.state !== 'needs_preferences' &&
      !showPreferencesForm &&
      !isPreferencesHoldingError
    )
      return
    setProfile(undefined)
    setPreferencesFetchError(false)
    let active = true
    void data.loadProfile().then((res) => {
      if (!active) return
      if (!res.ok) {
        if (!handleFailure(res.error)) setPreferencesFetchError(true)
        return
      }
      setProfile(res.data.profile)
    })
    return () => {
      active = false
    }
  }, [
    auth,
    enrollmentState?.state,
    showPreferencesForm,
    enrollmentRetry,
    isPreferencesHoldingError,
    handleFailure,
  ])

  // The plan is requested at once with the enrollment and the history. `scheduleFresh` records
  // that the server has answered with a plan; when enrollment later turns out `active` and it has
  // not (a new person whose first plan was not ready), the request is made again.
  const scheduleFresh = useRef(false)
  const scheduleInflight = useRef(false)
  useEffect(() => {
    if (!isAuthenticated || userId === null) return
    void scheduleRetry
    setScheduleServerDay(null)
    setScheduleFetchError(false)
    setScheduleNotFound(false)
    setScheduleTooNew(false)
    let active = true
    scheduleInflight.current = true
    void data.loadSchedule(userId).then((res) => {
      if (!active) return
      scheduleInflight.current = false
      setScheduleAnswered(true)
      if (!res.ok) {
        scheduleFresh.current = false
        setScheduleServerDay(null)
        if (res.error.kind === 'not_found') setScheduleNotFound(true)
        else if (res.error.kind === 'schedule_too_new') setScheduleTooNew(true)
        else if (!handleFailure(res.error)) setScheduleFetchError(true)
        return
      }
      scheduleFresh.current = !res.data.fromCache
      setScheduleServerDay(res.data.fromCache ? null : localToday())
      if (res.data.swapsFailed) setSwapsFailed((n) => n + 1)
      const next = res.data.schedule
      setScheduleOwner(userId)
      // The same plan keeps its object; a swap changes an exercise but not the title or dates.
      setSchedule((prev) => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next))
    })
    return () => {
      active = false
      scheduleInflight.current = false
    }
  }, [isAuthenticated, userId, scheduleRetry, handleFailure])

  const enrollmentActive = enrollmentState?.state === 'active'
  useEffect(() => {
    if (enrollmentActive && !scheduleFresh.current && !scheduleInflight.current) {
      setScheduleRetry((n) => n + 1)
    }
  }, [enrollmentActive])

  // Show the schedule last saved on this device for this person while the fresh one loads.
  useEffect(() => {
    if (!userId) return
    // The plan shown before sign-in belonged to whoever the device stored; never keep it for another
    // person (`schedule` above already hides it; this replaces it with their own saved copy).
    if (scheduleOwner !== null && scheduleOwner !== userId) {
      setSchedule(data.readCachedSchedule(userId))
      setScheduleOwner(userId)
      setScheduleAnswered(false)
    } else {
      setSchedule((prev) => prev ?? data.readCachedSchedule(userId))
    }
  }, [userId, scheduleOwner])

  const retryAfterAuthUnavailable = (): void => {
    setAuthUnavailable(false)
    setEnrollmentRetry((n) => n + 1)
    setScheduleRetry((n) => n + 1)
    setSessionsRetry((n) => n + 1)
  }
  const retrySessions = (): void => {
    setSessionsFetchError(false)
    setSessionsRetry((n) => n + 1)
  }
  const retryEnrollment = (): void => {
    setEnrollmentFetchError(false)
    manualCheck.current = true
    setEnrollmentRetry((n) => n + 1)
  }
  const checkEnrollmentAgain = (): void => {
    manualCheck.current = true
    setEnrollmentRetry((n) => n + 1)
  }
  const pollEnrollment = (): void => setEnrollmentRetry((n) => n + 1)
  const retryPreferences = (): void => {
    setPreferencesFetchError(false)
    setProfile(undefined)
    setEnrollmentRetry((n) => n + 1)
  }
  const reloadProfile = (): void => {
    setProfile(undefined)
    setEnrollmentRetry((n) => n + 1)
  }
  const retrySchedule = (): void => {
    setScheduleFetchError(false)
    setScheduleNotFound(false)
    setSchedule(null)
    setScheduleRetry((n) => n + 1)
  }
  const checkScheduleAgain = (): void => {
    setScheduleNotFound(false)
    setScheduleRetry((n) => n + 1)
  }
  const reloadPlan = (): void => setScheduleRetry((n) => n + 1)

  return {
    enrollmentState,
    enrollmentFetchError,
    enrollmentUnreachable,
    profile,
    preferencesFetchError,
    schedule,
    planConfirmed,
    scheduleServerDay,
    scheduleFetchError,
    scheduleNotFound,
    scheduleTooNew,
    storageKey,
    weekDay,
    weekAdjustment: adjustment,
    sessions,
    setEffort,
    sessionsReady,
    sessionsFetchError,
    retrySessions,
    addSession,
    log,
    logLastDone,
    fetchLog,
    handleFailure,
    retryAfterAuthUnavailable,
    retryEnrollment,
    checkEnrollmentAgain,
    pollEnrollment,
    retryPreferences,
    reloadProfile,
    retrySchedule,
    checkScheduleAgain,
    reloadPlan,
    swapsFailed,
  }
}

import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { AuthData } from './auth'
import { syncTimezone } from './clientOps'
import { AuthGate } from './components/AuthGate'
import { PlanView } from './components/PlanView'
import { SheetHost } from './components/SheetHost'
import { useActiveWorkout } from './hooks/useActiveWorkout'
import { type AppData, useAppData } from './hooks/useAppData'
import { type AuthSession, useAuthSession } from './hooks/useAuthSession'
import { useRest } from './hooks/useRest'
import { type Route, useRoute } from './hooks/useRoute'
import { useWeightUnitState, WeightUnitContext } from './hooks/useWeightUnit'
import * as app from './i18n/en/app'
import { logger } from './logger'
import { PlanActionsContext, usePlanActions } from './planActions'
import { Blank } from './screens/Blank'
import { AccountConflict, EmailNotVerified, Removed } from './screens/Blocked'
import { OnboardingForm } from './screens/lazy'
import { NotEnrolled } from './screens/NotEnrolled'
import { PreferencesHolding } from './screens/PreferencesHolding'
import { PublicPrivacy } from './screens/PublicPrivacy'
import {
  AuthUnavailable,
  ConnectionError,
  PreferencesError,
  ScheduleError,
} from './screens/RetryScreen'
import { closeSheet } from './sheets'
import type { EnrollmentState } from './types'
import { updateGate } from './updateGate'
import { readActiveWorkout } from './utils/activeWorkout'
import { reloadApp } from './utils/reloadApp'

// `settled`: a screen with no form to fill, where a reload loses nothing (updateGate.ts).
type View =
  | { plan: true; readOnly: boolean }
  | { plan: false; element: JSX.Element; settled?: boolean }

/** What the screen ladder reads. */
interface Ladder {
  session: AuthSession
  route: Route
  setRoute: (route: Route) => void
  d: AppData
  editingAnswers: boolean
  setEditingAnswers: (editing: boolean) => void
  showPreferencesForm: boolean
  setShowPreferencesForm: (show: boolean) => void
}

const screen = (element: JSX.Element): View => ({ plan: false, element })
const settled = (element: JSX.Element): View => ({ plan: false, element, settled: true })
const plan = (readOnly: boolean): View => ({ plan: true, readOnly })

/** A removed person, or one the server does not let in (unverified, a conflict, not on the list). */
function blockedView(l: Ladder, auth: AuthData, state: EnrollmentState): View {
  const blocked = { email: auth.user.email, onLogout: l.session.handleLogout }
  if (state.state === 'removed') return settled(<Removed {...blocked} />)
  if (state.reason === 'email_not_verified') return settled(<EmailNotVerified {...blocked} />)
  if (state.reason === 'account_conflict') return settled(<AccountConflict {...blocked} />)
  return screen(
    <NotEnrolled {...blocked} onJoined={l.d.checkEnrollmentAgain} onFailure={l.d.handleFailure} />,
  )
}

/** Waiting for the first block: the waiting screen, or the form to correct and resubmit the answers. */
function holdingView(l: Ladder, auth: AuthData, state: EnrollmentState): View {
  const { d, editingAnswers, setEditingAnswers } = l
  const sub = state.holdingSubState
  if (sub === 'error' || sub === 'escalated_timeout' || editingAnswers) {
    if (d.profile === undefined && !d.preferencesFetchError) return screen(<Blank />)
    if (!d.preferencesFetchError) {
      return screen(
        <OnboardingForm
          onFailure={d.handleFailure}
          initialProfile={d.profile}
          userId={auth.user.id}
          resubmit
          {...(editingAnswers
            ? { onCancel: () => setEditingAnswers(false), backTo: app.placeWaitingScreen }
            : {})}
          onComplete={() => {
            setEditingAnswers(false)
            d.reloadProfile()
          }}
        />,
      )
    }
    if (editingAnswers) return settled(<PreferencesError onRetry={d.retryPreferences} />)
  }
  return settled(
    <PreferencesHolding
      sub={sub}
      unreachable={d.enrollmentUnreachable}
      onCheckAgain={d.checkEnrollmentAgain}
      onPoll={d.pollEnrollment}
      onEditAnswers={() => setEditingAnswers(true)}
      onLogout={l.session.handleLogout}
    />,
  )
}

/** An active person: the preferences form when open, an error about the schedule, or the plan. */
function activeView(l: Ladder): View {
  const { d } = l
  if (l.showPreferencesForm) {
    if (d.profile === undefined) return screen(<Blank />)
    return screen(
      <OnboardingForm
        onFailure={d.handleFailure}
        initialProfile={d.profile}
        updateOnly
        onCancel={() => l.setShowPreferencesForm(false)}
        onComplete={() => {
          l.setShowPreferencesForm(false)
          d.reloadProfile()
        }}
      />,
    )
  }
  // Even over the device's older copy: a newer block exists, so the older one is not the one to train.
  // Reload takes a waiting version at once, like the crash screen's (reloadApp).
  if (d.scheduleTooNew) return settled(<ScheduleError kind="too_new" onRetry={reloadApp} />)
  if (d.scheduleFetchError && !d.schedule) {
    return settled(<ScheduleError kind="load_failed" onRetry={d.retrySchedule} />)
  }
  if (d.scheduleNotFound) {
    return settled(<ScheduleError kind="not_ready" onRetry={d.checkScheduleAgain} />)
  }
  if (d.schedule === null) return screen(<Blank />)
  if (d.schedule.days.length === 0) {
    return settled(<ScheduleError kind="empty" onRetry={d.reloadPlan} />)
  }
  return plan(false)
}

/** Which screen is on show. */
function pickView(l: Ladder): View {
  const { session, d } = l
  const { authState, auth } = session
  const enrollment = d.enrollmentState
  if (authState === 'login') {
    return screen(
      l.route === 'privacy' ? (
        <PublicPrivacy onBack={() => l.setRoute('today')} />
      ) : (
        <AuthGate onAuth={session.handleAuth} />
      ),
    )
  }
  // The plan saved on this device is drawn at once, read-only until the person is confirmed.
  if (authState === 'checking') return d.schedule ? plan(true) : screen(<Blank />)
  // authState === 'authenticated' requires auth to be set.
  if (!auth) return screen(<Blank />)
  if (session.authUnavailable) {
    return settled(<AuthUnavailable onRetry={d.retryAfterAuthUnavailable} />)
  }
  // Offline with a saved plan: keep showing it (the notice offers a retry) instead of an error screen.
  if (d.enrollmentFetchError && !d.schedule) {
    return settled(<ConnectionError onRetry={d.retryEnrollment} />)
  }
  if (enrollment === null) return d.schedule ? plan(false) : screen(<Blank />)
  if (enrollment.state === 'removed' || enrollment.state === 'unknown') {
    return blockedView(l, auth, enrollment)
  }
  if (enrollment.state === 'needs_preferences') {
    if (d.profile === undefined && !d.preferencesFetchError) return screen(<Blank />)
    if (d.preferencesFetchError) return settled(<PreferencesError onRetry={d.retryPreferences} />)
    return screen(
      <OnboardingForm
        onFailure={d.handleFailure}
        initialProfile={d.profile}
        userId={auth.user.id}
        onComplete={d.reloadProfile}
      />,
    )
  }
  if (enrollment.state === 'preferences_holding') return holdingView(l, auth, enrollment)
  return activeView(l)
}

export const App = (): JSX.Element => {
  const session = useAuthSession()
  const { authState, auth, setAuthUnavailable, handleLogout } = session
  const [showPreferencesForm, setShowPreferencesForm] = useState(false)
  const [editingAnswers, setEditingAnswers] = useState(false)
  const { route, setRoute } = useRoute()
  const d = useAppData(auth, authState, showPreferencesForm || editingAnswers, setAuthUnavailable)
  const { enrollmentState, schedule, handleFailure } = d
  // Once the person has a profile (holding for their first block, or active), keep the stored time zone equal to
  // the device's, so even the first block is dated in their zone (never blocks).
  const enrolled =
    enrollmentState?.state === 'active' || enrollmentState?.state === 'preferences_holding'
  useEffect(() => {
    if (!enrolled) return
    syncTimezone().catch((e) => logger.warn('timezone', e))
  }, [enrolled])
  const weightUnit = useWeightUnitState(auth?.user.id ?? null, enrolled)
  // The ladder runs before the workout hooks: they need to know whether the plan is on screen
  // (Back belongs to the workout only there).
  const view = pickView({
    session,
    route,
    setRoute,
    d,
    editingAnswers,
    setEditingAnswers,
    showPreferencesForm,
    setShowPreferencesForm,
  })
  // Only the interactive plan owns Back and the sheets.
  const planVisible = view.plan && !view.readOnly
  useEffect(() => {
    // A sheet left open on a screen that is going away (the profile form, a blocked account) would
    // wait invisibly with its own history entry.
    if (!planVisible) closeSheet()
  }, [planVisible])
  // Off the plan the update gate hears `active` while a workout is stored (Preferences opened mid-workout),
  // `idle` on a settled screen, and `unknown` on sign-in, the forms, the invite screen and the loading
  // screen (updateGate.ts). On the plan the workout hook reports.
  const settledView = !view.plan && view.settled === true
  useEffect(() => {
    if (view.plan) return
    const stored = readActiveWorkout(d.storageKey) !== null
    updateGate.setWorkout(stored ? 'active' : settledView ? 'idle' : 'unknown')
  }, [view.plan, settledView, d.storageKey])

  const rest = useRest(d.storageKey)
  const w = useActiveWorkout({
    auth,
    authState,
    schedule,
    storageKey: d.storageKey,
    fetchLog: d.fetchLog,
    handleFailure,
    addSession: d.addSession,
    setEffort: d.setEffort,
    planVisible,
    onEnd: rest.skip,
  })
  const { flash } = w
  useEffect(() => {
    if (d.swapsFailed > 0) flash(app.swapsFailed)
  }, [d.swapsFailed, flash])
  // Feedback and Undo of an exercise row (and of the How-to sheet) act on the block on show.
  const planActions = usePlanActions(schedule?.block_id, d.reloadPlan, handleFailure, flash)

  const body = view.plan ? (
    schedule ? (
      <PlanView
        schedule={schedule}
        readOnly={view.readOnly}
        auth={auth}
        d={d}
        w={w}
        rest={rest}
        route={route}
        setRoute={setRoute}
        onPreferences={() => setShowPreferencesForm(true)}
        onLogout={handleLogout}
      />
    ) : (
      <Blank />
    )
  ) : (
    view.element
  )
  // The one sheet host lives at the root so it exists for every screen.
  return (
    <WeightUnitContext.Provider value={weightUnit}>
      <PlanActionsContext.Provider value={planVisible ? planActions : null}>
        {body}
        <SheetHost />
      </PlanActionsContext.Provider>
    </WeightUnitContext.Provider>
  )
}

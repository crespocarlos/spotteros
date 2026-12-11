import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { AuthGate } from './components/AuthGate'
import { PlanView } from './components/PlanView'
import { SheetHost } from './components/SheetHost'
import type { TermsGateProps } from './components/TermsGate'
import { TERMS_VERSION, termsOutdated } from './constants/copy'
import { useActiveWorkout } from './hooks/useActiveWorkout'
import { useAppData } from './hooks/useAppData'
import { useAuthSession } from './hooks/useAuthSession'
import { useRest } from './hooks/useRest'
import { useRoute } from './hooks/useRoute'
import { useWeightUnitState, WeightUnitContext } from './hooks/useWeightUnit'
import * as app from './i18n/en/app'
import { logger } from './logger'
import { PlanActionsContext, usePlanActions } from './planActions'
import { AccountConflict } from './screens/AccountConflict'
import { AuthUnavailable } from './screens/AuthUnavailable'
import { Blank } from './screens/Blank'
import { ConnectionError } from './screens/ConnectionError'
import { EmailNotVerified } from './screens/EmailNotVerified'
import { NotEnrolled } from './screens/NotEnrolled'
import { PreferencesError } from './screens/PreferencesError'
import { PreferencesHolding } from './screens/PreferencesHolding'
import { PublicPrivacy } from './screens/PublicPrivacy'
import { Removed } from './screens/Removed'
import { ScheduleError } from './screens/ScheduleError'
import { closeSheet } from './sheets'
import { updateGate } from './updateGate'
import { readActiveWorkout } from './utils/activeWorkout'
import { lazyComponent } from './utils/lazyComponent'
import { reloadApp } from './utils/reloadApp'

// Loaded on first use: the onboarding form is shown once (the stats sheet is a lazy slot, see sheetSlots).
const OnboardingForm = lazyComponent(
  () => import('./components/OnboardingForm').then((m) => m.OnboardingForm),
  () => <Blank />,
)

// The privacy-notice gate: shown once per notice version, before onboarding or the plan.
const TermsGate = lazyComponent<TermsGateProps>(
  () => import('./components/TermsGate').then((m) => m.TermsGate),
  () => <Blank />,
)

// `settled`: a screen with no form to fill, where a reload loses nothing (updateGate.ts).
type View =
  | { plan: true; readOnly: boolean }
  | { plan: false; element: JSX.Element; settled?: boolean }

export const App = (): JSX.Element => {
  const { authState, auth, authUnavailable, setAuthUnavailable, handleAuth, handleLogout } =
    useAuthSession()
  const [showPreferencesForm, setShowPreferencesForm] = useState(false)
  const [editingAnswers, setEditingAnswers] = useState(false)
  const [termsAccepted, setTermsAccepted] = useState(false)
  const { route, setRoute } = useRoute()
  const d = useAppData(auth, authState, showPreferencesForm || editingAnswers, setAuthUnavailable)
  const { enrollmentState, profile, schedule, handleFailure } = d
  // Once the person has a profile (holding for their first block, or active), keep the stored time zone equal to
  // the device's, so even the first block is dated in their zone (a lazy chunk; never blocks).
  const enrolled =
    enrollmentState?.state === 'active' || enrollmentState?.state === 'preferences_holding'
  useEffect(() => {
    if (!enrolled) return
    import('./clientOps').then((m) => m.syncTimezone()).catch((e) => logger.warn('timezone', e))
  }, [enrolled])
  const weightUnit = useWeightUnitState(auth?.user.id ?? null, enrolled)
  // Which screen is on show. The ladder runs before the workout hooks because they need to know
  // whether the plan is the one on screen (Back belongs to the workout only there).
  const screen = (element: JSX.Element): View => ({ plan: false, element })
  const settled = (element: JSX.Element): View => ({ plan: false, element, settled: true })
  const plan = (readOnly: boolean): View => ({ plan: true, readOnly })
  const pickView = (): View => {
    if (authState === 'login') {
      return screen(
        route === 'privacy' ? (
          <PublicPrivacy onBack={() => setRoute('today')} />
        ) : (
          <AuthGate onAuth={handleAuth} />
        ),
      )
    }
    // The plan saved on this device is drawn at once, before the session and the enrollment answer
    // are known; it is read-only until the person is confirmed, and any answer other than an
    // enrolled person replaces it (the branches below).
    if (authState === 'checking') return schedule ? plan(true) : screen(<Blank />)
    // auth is guaranteed non-null from here — authState === 'authenticated' requires auth to be set
    if (!auth) return screen(<Blank />)
    if (authUnavailable) return settled(<AuthUnavailable onRetry={d.retryAfterAuthUnavailable} />)
    // Offline with a saved plan: keep showing it (the notice offers a retry) instead of an error screen.
    if (d.enrollmentFetchError && !schedule) {
      return settled(<ConnectionError onRetry={d.retryEnrollment} />)
    }
    if (enrollmentState === null) return schedule ? plan(false) : screen(<Blank />)

    if (enrollmentState.state === 'removed') {
      return settled(<Removed email={auth.user.email} onLogout={handleLogout} />)
    }
    if (enrollmentState.state === 'unknown') {
      const blocked = { email: auth.user.email, onLogout: handleLogout }
      if (enrollmentState.reason === 'email_not_verified') {
        return settled(<EmailNotVerified {...blocked} />)
      }
      if (enrollmentState.reason === 'account_conflict') {
        return settled(<AccountConflict {...blocked} />)
      }
      return screen(
        <NotEnrolled {...blocked} onJoined={d.checkEnrollmentAgain} onFailure={handleFailure} />,
      )
    }

    // Everyone on the list accepts the privacy notice once per version (the server keeps which). The
    // gate asks when the stored version is not the app's (`termsOutdated`: an earlier month, or other
    // operator facts in the same month; never a later month), and never in the middle of a workout:
    // it appears after the workout ends.
    const { termsVersion } = enrollmentState
    if (
      termsOutdated(termsVersion, TERMS_VERSION) &&
      !termsAccepted &&
      !readActiveWorkout(d.storageKey)
    ) {
      return screen(
        route === 'privacy' ? (
          <PublicPrivacy onBack={() => setRoute('today')} />
        ) : (
          <TermsGate
            onAccepted={() => setTermsAccepted(true)}
            onFailure={handleFailure}
            onLogout={handleLogout}
            returning={Boolean(termsVersion) || enrollmentState.state !== 'needs_preferences'}
            updated={Boolean(termsVersion)}
          />
        ),
      )
    }

    if (enrollmentState.state === 'needs_preferences') {
      // Wait until we've attempted to fetch existing preferences before showing the form
      if (profile === undefined && !d.preferencesFetchError) return screen(<Blank />)
      if (d.preferencesFetchError) return settled(<PreferencesError onRetry={d.retryPreferences} />)
      return screen(
        <OnboardingForm
          onFailure={handleFailure}
          initialProfile={profile}
          userId={auth.user.id}
          onComplete={d.reloadProfile}
        />,
      )
    }

    if (enrollmentState.state === 'preferences_holding') {
      const sub = enrollmentState.holdingSubState
      if (sub === 'error' || sub === 'escalated_timeout' || editingAnswers) {
        // The form to correct and resubmit the answers (also "Edit my answers" while waiting)
        if (profile === undefined && !d.preferencesFetchError) return screen(<Blank />)
        if (!d.preferencesFetchError) {
          return screen(
            <OnboardingForm
              onFailure={handleFailure}
              initialProfile={profile}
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
          onLogout={handleLogout}
        />,
      )
    }

    if (showPreferencesForm) {
      if (profile === undefined) return screen(<Blank />)
      return screen(
        <OnboardingForm
          onFailure={handleFailure}
          initialProfile={profile}
          updateOnly
          onCancel={() => setShowPreferencesForm(false)}
          onComplete={() => {
            setShowPreferencesForm(false)
            d.reloadProfile()
          }}
        />,
      )
    }

    // Even over the device's older copy: a newer block exists, so the older one is not the one to train.
    // Reload takes a waiting version at once, like the crash screen's (reloadApp).
    if (d.scheduleTooNew) {
      return settled(<ScheduleError kind="too_new" onRetry={reloadApp} />)
    }
    if (d.scheduleFetchError && !schedule) {
      return settled(<ScheduleError kind="load_failed" onRetry={d.retrySchedule} />)
    }
    if (d.scheduleNotFound) {
      return settled(<ScheduleError kind="not_ready" onRetry={d.checkScheduleAgain} />)
    }
    if (schedule === null) return screen(<Blank />)
    if (schedule.days.length === 0) {
      return settled(<ScheduleError kind="empty" onRetry={d.reloadPlan} />)
    }
    return plan(false)
  }
  const view = pickView()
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
    weekAdjustment: d.weekAdjustment,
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

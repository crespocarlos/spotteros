import type { JSX } from 'preact'
import { useEffect, useMemo, useRef } from 'preact/hooks'
import type { AuthData } from '../auth'
import type { useActiveWorkout } from '../hooks/useActiveWorkout'
import type { useAppData } from '../hooks/useAppData'
import type { useRest } from '../hooks/useRest'
import type { Route } from '../hooks/useRoute'
import { openSheet } from '../sheets'
import { planOverdue } from '../stats/planOverdue'
import { planStreak } from '../stats/weeks'
import type { Schedule } from '../types'
import { Button } from '../ui/Button'
import { localToday } from '../utils/dates'
import { lazyComponent } from '../utils/lazyComponent'
import { parseRestSeconds } from '../utils/parseRestSeconds'
import { warmSets } from './ExerciseCard'
import { PlanTab } from './PlanTab'
import { PrivacyPage } from './PrivacyPage'
import { ProgressTab } from './ProgressTab'
import { RestBar } from './RestBar'
import { SettingsButton } from './SettingsButton'
import { TabBar } from './TabBar'
import { TimerBar } from './TimerBar'
import { Toast } from './Toast'
import { TodayTab } from './TodayTab'
import { WorkoutHeader } from './WorkoutHeader'

interface PlanViewProps {
  schedule: Schedule
  /** The saved plan before sign-in is confirmed: nothing can be started yet. */
  readOnly: boolean
  auth: AuthData | null
  d: ReturnType<typeof useAppData>
  w: ReturnType<typeof useActiveWorkout>
  rest: ReturnType<typeof useRest>
  route: Route
  setRoute: (route: Route) => void
  onPreferences: () => void
  onLogout: () => void
}

// The admin page is a chunk of its own: only the people who run a deployment ever open it.
const AdminPage = lazyComponent(
  () => import('./AdminPage').then((m) => m.AdminPage),
  () => <p class="text-sm text-text-muted">Loading…</p>,
)

// The late-block card is a chunk of its own: the entry is at its budget and most people never see
// it. A failed load shows nothing: the card is advice, training goes on without it.
const PlanOverdueCard = lazyComponent(
  () => import('./PlanOverdueBody').then((m) => m.PlanOverdueBody),
  () => null,
  { Error: () => null },
)

type TabRoute = Exclude<Route, 'privacy' | 'admin'>
const ROUTE_NAMES: Record<TabRoute, string> = { today: 'Today', plan: 'Plan', progress: 'Progress' }

/** The signed-in app: header, the tab on show, the pinned bars and the tab bar. */
export const PlanView = ({
  schedule,
  readOnly,
  auth,
  d,
  w,
  rest,
  route,
  setRoute,
  onPreferences,
  onLogout,
}: PlanViewProps): JSX.Element => {
  const { enrollmentState } = d
  const { startedAt, activeDay } = w
  const restShowing = startedAt !== null && rest.remaining !== null
  const name = enrollmentState?.name ?? auth?.user.email ?? ''
  const refreshError =
    d.sessionsFetchError || d.scheduleFetchError || (d.enrollmentFetchError && !readOnly)
  const sessionCount = d.sessions.length
  const today = localToday()
  // Only on a schedule the server sent today: a device copy served offline, or an answer from a day
  // before (a PWA resumed later), may be older than the live block. Never on the read-only copy
  // before sign-in, and not during a workout.
  const nextBlockLate =
    d.scheduleServerDay === today &&
    !readOnly &&
    startedAt === null &&
    planOverdue(schedule, today) === 'overdue'
  const streak = useMemo(
    () => planStreak(d.sessions, schedule, localToday()),
    [d.sessions, schedule],
  )
  // The weight and reps controls, the how-to and the crash screen are loaded while the browser is idle (from
  // the precache when offline), and the exercise-id map when online, so a workout can use them later.
  useEffect(() => {
    const idle = window.requestIdleCallback
    if (idle) {
      const handle = idle(warmSets, { timeout: 4000 })
      return () => window.cancelIdleCallback?.(handle)
    }
    const timer = setTimeout(warmSets, 1500)
    return () => clearTimeout(timer)
  }, [schedule])
  const start = (idx: number): void => w.handleStart(idx)
  // Settings opens from every tab; Privacy goes back to the tab it was opened from.
  const settingsFrom = useRef<TabRoute>('today')
  const backTo = settingsFrom.current

  return (
    <div class="app-shell min-h-screen bg-app-bg">
      {startedAt !== null && <TimerBar startedAt={startedAt} />}
      {startedAt !== null && <RestBar rest={rest} />}
      <div class="mx-auto max-w-lg tab-pad" inert={readOnly} aria-busy={readOnly}>
        {route === 'privacy' || route === 'admin' ? (
          <div class="px-5 py-8">
            {route === 'privacy' ? (
              <PrivacyPage backTo={ROUTE_NAMES[backTo]} onBack={() => setRoute(backTo)} />
            ) : (
              <AdminPage backTo={ROUTE_NAMES[backTo]} onBack={() => setRoute(backTo)} />
            )}
          </div>
        ) : (
          <>
            <WorkoutHeader
              schedule={schedule}
              userName={enrollmentState?.name}
              actions={
                <SettingsButton
                  name={name}
                  onOpen={() => {
                    settingsFrom.current = route
                    openSheet('settings', {
                      name,
                      email: auth?.user.email ?? '',
                      onPreferences,
                      onPrivacy: () => setRoute('privacy'),
                      onAdmin: () => setRoute('admin'),
                      onAccount: (mode) =>
                        openSheet('account', {
                          mode,
                          onSignOut: onLogout,
                          onFailure: d.handleFailure,
                          onImported: () => void d.fetchLog(),
                        }),
                      onExcluded: () =>
                        openSheet('excludedExercises', { onFailure: d.handleFailure }),
                      onSignOut: onLogout,
                    })
                  }}
                />
              }
            />
            <div
              class={`flex flex-col gap-3 px-4 ${startedAt !== null ? 'workout-active-pad' : ''}`}
            >
              {refreshError && (
                <div class="flex items-center justify-between gap-3 rounded-control bg-surface-2 px-4 py-3 text-sm text-text-secondary">
                  <span>Could not refresh your data. What you see may be out of date.</span>
                  <Button
                    onClick={() => {
                      if (d.enrollmentFetchError) d.retryEnrollment()
                      if (d.scheduleFetchError) d.reloadPlan()
                      if (d.sessionsFetchError) d.retrySessions()
                    }}
                  >
                    Retry
                  </Button>
                </div>
              )}
              {enrollmentState?.incompletePreferences && (
                <div class="rounded-control bg-warning/20 px-4 py-3 text-sm text-warning-soft">
                  {enrollmentState.profileIncomplete && enrollmentState.equipmentOutdated
                    ? 'Your profile needs a few more answers, and we added new equipment options.'
                    : enrollmentState.equipmentOutdated
                      ? 'We added new equipment options. Review yours.'
                      : "Your preferences aren't complete, so your block may not be personalised."}{' '}
                  <button type="button" onClick={onPreferences} class="min-h-11 underline">
                    {enrollmentState.profileIncomplete || !enrollmentState.equipmentOutdated
                      ? 'Complete now'
                      : 'Review now'}
                  </button>
                </div>
              )}
              {route === 'today' && nextBlockLate && (
                <PlanOverdueCard toDate={schedule.to_date} today={today} />
              )}
              {route === 'today' && (
                <TodayTab
                  schedule={schedule}
                  sessions={d.sessions}
                  sessionsReady={d.sessionsReady}
                  sessionsFailed={d.sessionsFetchError}
                  log={d.log}
                  logLastDone={d.logLastDone}
                  storageKey={d.storageKey}
                  weekAdjustment={d.weekAdjustment}
                  weekDay={d.weekDay}
                  planConfirmed={d.planConfirmed}
                  activeDay={activeDay}
                  saving={w.saving}
                  onStart={start}
                  onReset={w.handleReset}
                  onDone={(idx) =>
                    w.handleDone(
                      schedule.days[idx]?.title ?? '',
                      startedAt ? Math.round((Date.now() - startedAt) / 1000) : 0,
                    )
                  }
                  onRestStart={(text, exerciseKey) => {
                    const seconds = parseRestSeconds(text)
                    if (seconds) rest.start(seconds, exerciseKey)
                  }}
                  onRestCancel={rest.cancelFor}
                  onNotice={w.flash}
                  onSeePlan={() => setRoute('plan')}
                  readOnly={readOnly}
                />
              )}
              {route === 'plan' && (
                <PlanTab
                  schedule={schedule}
                  activeDay={activeDay}
                  startDisabled={!d.planConfirmed}
                  nextBlockLate={nextBlockLate}
                  weekAdjustment={d.weekAdjustment}
                  weekDay={d.weekDay}
                  onStartDay={(idx) => {
                    start(idx)
                    setRoute('today')
                  }}
                  onNewBlock={() => openSheet('newBlock', { onFailure: d.handleFailure })}
                  onCoachInputs={() => {
                    if (schedule.inputs) openSheet('coachInputs', { inputs: schedule.inputs })
                  }}
                />
              )}
              {route === 'progress' && (
                <ProgressTab
                  sessions={d.sessions}
                  schedule={schedule}
                  ready={d.sessionsReady}
                  failed={d.sessionsFetchError}
                  onRetry={d.retrySessions}
                  experience={d.profile?.experience ?? null}
                  goal={d.profile?.goal ?? null}
                  onRate={(id, effort) => void w.handleRate(id, effort)}
                  onFailure={d.handleFailure}
                />
              )}
            </div>
            {route === 'today' &&
              activeDay === null &&
              (d.sessionsReady ? (
                sessionCount > 0 && (
                  <p class="px-4 pb-6 pt-2 text-center text-xs text-text-muted">
                    {sessionCount} workout{sessionCount !== 1 ? 's' : ''} · {streak} week
                    {streak !== 1 ? 's' : ''} streak
                  </p>
                )
              ) : (
                <div class="mx-auto mb-6 mt-2 h-3 w-40 animate-pulse rounded bg-surface-2" />
              ))}
          </>
        )}
      </div>
      <TabBar route={route} onSelect={setRoute} />
      {w.toast && (
        <Toast
          toast={w.toast}
          onDismiss={w.dismissToast}
          onHold={w.holdToast}
          stack={{ timer: startedAt !== null, rest: restShowing }}
        />
      )}
    </div>
  )
}

import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import type { JSX } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingForm } from './components/OnboardingForm'
import { PlanOverdueBody } from './components/PlanOverdueBody'
import { PlanTab } from './components/PlanTab'
import { PrivacyPage } from './components/PrivacyPage'
import { ProgressTab } from './components/ProgressTab'
import { SettingsSheet } from './components/SettingsSheet'
import { TodayTab } from './components/TodayTab'
import { WorkoutHeader } from './components/WorkoutHeader'
import { resetEntries } from './nav'
import { AccountConflict } from './screens/AccountConflict'
import { AuthUnavailable } from './screens/AuthUnavailable'
import { Blank } from './screens/Blank'
import { ConnectionError } from './screens/ConnectionError'
import { EmailNotVerified } from './screens/EmailNotVerified'
import { NotEnrolled } from './screens/NotEnrolled'
import { PreferencesError } from './screens/PreferencesError'
import { PreferencesHolding } from './screens/PreferencesHolding'
import { Removed } from './screens/Removed'
import { ScheduleError } from './screens/ScheduleError'
import { installFakeHistory } from './testing/fakeHistory'
import type { Schedule } from './types'
import { localToday } from './utils/dates'

vi.mock('./data', () => ({ data: { saveProfile: vi.fn() } }))
vi.mock('./auth', () => ({
  requestEmailCode: vi.fn(),
  verifyEmailCode: vi.fn(),
  signInWithGoogleToken: vi.fn(),
}))
vi.mock('./googleSignIn', () => ({ renderGoogleButton: vi.fn(async () => {}) }))

afterEach(() => {
  cleanup()
  resetEntries()
})

const schedule: Schedule = {
  title: 'Workout 7',
  from_date: '2026-01-01',
  to_date: '2026-01-28',
  coach_note: 'Keep your form clean.',
  days: [
    { title: 'Upper A', exercises: [{ name: 'Bench', prescription: '4 / 8', rest: '90s' }] },
    { title: 'Lower A', exercises: [{ name: 'Squat', prescription: '4 / 6 to 8', rest: '2m' }] },
  ],
}
const noop = (): void => {}
const holding = { onCheckAgain: noop, onEditAnswers: noop, onLogout: noop }

const SCREENS: [string, () => JSX.Element][] = [
  ['sign-in', () => <AuthGateLazy />],
  ['preferences form', () => <OnboardingForm onFailure={() => false} onComplete={noop} />],
  [
    'preferences page',
    () => <OnboardingForm onFailure={() => false} onComplete={noop} onCancel={noop} updateOnly />,
  ],
  ['resubmit form', () => <OnboardingForm onFailure={() => false} onComplete={noop} resubmit />],
  ['blank', () => <Blank />],
  [
    'not enrolled',
    () => <NotEnrolled email="a@b.c" onLogout={noop} onJoined={noop} onFailure={noop} />,
  ],
  ['removed', () => <Removed email="a@b.c" onLogout={noop} />],
  ['account conflict', () => <AccountConflict email="a@b.c" onLogout={noop} />],
  ['email not confirmed', () => <EmailNotVerified email="a@b.c" onLogout={noop} />],
  ['auth unavailable', () => <AuthUnavailable onRetry={noop} />],
  ['connection error', () => <ConnectionError onRetry={noop} />],
  ['preferences error', () => <PreferencesError onRetry={noop} />],
  ['holding: generating', () => <PreferencesHolding sub="post_generation" {...holding} />],
  ['holding: waiting', () => <PreferencesHolding sub="waiting" {...holding} />],
  ['holding: slow', () => <PreferencesHolding sub="escalated_timeout" {...holding} />],
  ['holding: error', () => <PreferencesHolding sub="error" {...holding} />],
  ['block could not load', () => <ScheduleError kind="load_failed" onRetry={noop} />],
  ['block not ready', () => <ScheduleError kind="not_ready" onRetry={noop} />],
  ['block empty', () => <ScheduleError kind="empty" onRetry={noop} />],
  ['block too new', () => <ScheduleError kind="too_new" onRetry={noop} />],
  [
    'today',
    () => (
      <TodayTab
        schedule={schedule}
        sessions={[]}
        sessionsReady
        sessionsFailed={false}
        log={{}}
        logLastDone={{}}
        storageKey="k"
        weekDay={localToday()}
        planConfirmed={false}
        activeDay={null}
        saving={false}
        readOnly={false}
        onStart={noop}
        onReset={noop}
        onDone={noop}
        onRestStart={noop}
        onRestCancel={noop}
        onSeePlan={noop}
      />
    ),
  ],
  [
    'plan',
    () => (
      <PlanTab
        schedule={schedule}
        activeDay={null}
        startDisabled={false}
        nextBlockLate
        weekDay={localToday()}
        onStartDay={noop}
      />
    ),
  ],
  ['next block late', () => <PlanOverdueBody toDate="2026-06-28" today="2026-07-01" />],
  [
    'progress',
    () => (
      <ProgressTab
        sessions={[]}
        schedule={schedule}
        ready
        failed={false}
        onRetry={noop}
        experience={null}
        goal={null}
        onRate={noop}
        onFailure={() => false}
      />
    ),
  ],
  ['privacy', () => <PrivacyPage onBack={noop} />],
  [
    'settings',
    () => (
      <SettingsSheet
        name="Ana"
        email="a@b.c"
        version="1.0.0"
        onPreferences={noop}
        onPrivacy={noop}
        onAdmin={noop}
        onAccount={noop}
        onExcluded={noop}
        onSignOut={noop}
      />
    ),
  ],
]

// The sign-in screen is imported lazily so the module mocks above are in place first.
import { AuthGate } from './components/AuthGate'

const AuthGateLazy = (): JSX.Element => <AuthGate onAuth={noop} />

// Words the app does not use: a vendor name, and older names for a block. The privacy notice is the one screen that
// names the services handling data (docs/ux/glossary.md), so only the old terms are checked there.
const FORBIDDEN = /supabase|programme/i
const OLD_TERMS = /programme/i

describe('the words on every screen', () => {
  it.each(SCREENS)('%s has no vendor name and no old term', (name, draw) => {
    installFakeHistory()
    const { container } = render(draw())
    expect(container.textContent ?? '').not.toMatch(name === 'privacy' ? OLD_TERMS : FORBIDDEN)
  })

  it('the open help list, the open exercise previews and the glossary use one term each', () => {
    installFakeHistory()
    const view = render(
      <SettingsSheet
        name="Ana"
        email="a@b.c"
        version="1.0.0"
        onPreferences={noop}
        onPrivacy={noop}
        onAdmin={noop}
        onAccount={noop}
        onExcluded={noop}
        onSignOut={noop}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Help and glossary' }))
    const text = view.container.textContent ?? ''
    expect(text).not.toMatch(FORBIDDEN)
    for (const term of ['Block', 'Workout', 'Exercise', 'Set']) {
      expect(screen.getByText(term, { selector: 'dt' })).toBeTruthy()
    }
  })

  it('the stored block title is shown as a block, never as a workout', () => {
    installFakeHistory()
    const { container } = render(
      <>
        <WorkoutHeader schedule={schedule} />
        <PlanTab
          schedule={schedule}
          activeDay={null}
          startDisabled={false}
          nextBlockLate={false}
          weekDay={localToday()}
          onStartDay={noop}
        />
      </>,
    )
    expect(container.textContent).toContain('Block 7')
    expect(container.textContent).not.toContain('Workout 7')
  })
})

import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { options } from 'preact'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import type { AuthData } from './auth'
import { DayCard } from './components/DayCard'
import { TERMS_VERSION } from './constants/copy'
import { resetEntries } from './nav'
import { PreferencesHolding } from './screens/lazy'
import { resetSheets } from './sheets'
import { installFakeHistory, settle } from './testing/fakeHistory'
import type { Schedule, SessionRow } from './types'
import { updateGate, type WorkoutState } from './updateGate'

const loadSession = vi.fn<() => Promise<AuthData | null>>()
const onAuthChange = vi.fn<(cb: (a: AuthData | null) => void) => () => void>()
vi.mock('./auth', () => ({
  loadSession: () => loadSession(),
  onAuthChange: (cb: (a: AuthData | null) => void) => onAuthChange(cb),
  signOut: vi.fn(async () => {}),
  requestEmailCode: vi.fn(),
  verifyEmailCode: vi.fn(),
  signInWithGoogleToken: vi.fn(),
}))
vi.mock('./components/AuthGate', () => ({
  AuthGate: ({ onAuth }: { onAuth: (a: AuthData) => void }) => (
    <button type="button" onClick={() => onAuth(authOf('u2'))}>
      sign in as the other person
    </button>
  ),
}))
vi.mock('./googleSignIn', () => ({ renderGoogleButton: vi.fn(), loadGoogle: vi.fn() }))

const loadEnrollment = vi.fn()
const loadSchedule = vi.fn()
const loadSessions = vi.fn()
const readCachedSchedule = vi.fn()
const loadProfile = vi.fn()
vi.mock('./data', () => ({
  data: {
    loadEnrollment: () => loadEnrollment(),
    loadSchedule: (...a: unknown[]) => loadSchedule(...a),
    loadSessions: () => loadSessions(),
    readCachedSchedule: (...a: unknown[]) => readCachedSchedule(...a),
    loadProfile: () => loadProfile(),
    logSession: vi.fn(),
    rateSession: vi.fn(),
    loadLastSets: async () => ({ ok: true, data: {} }),
  },
  newClientId: () => 'client-id-test',
}))

const schedule: Schedule = {
  title: 'Workout 7',
  from_date: '2026-01-01',
  to_date: '2026-01-28',
  days: [{ title: 'Push day', exercises: [{ name: 'Bench', prescription: '3 / 8', rest: '90s' }] }],
}
const authOf = (id: string, token = 't1'): AuthData => ({
  access_token: token,
  refresh_token: 'r',
  expires_at: 0,
  token_type: 'bearer',
  user: { id, email: 'a@b.c' },
})
const auth = (token = 't1'): AuthData => authOf('u1', token)
const session = (i: number): SessionRow => ({
  id: i,
  workout: 'Workout 7',
  day: 'Push day',
  duration_seconds: 1800,
  logged_at: new Date(Date.UTC(2025, 0, 1) + i * 86400_000).toISOString(),
  effort: null,
  user_id: 'u1',
  exercise_end_at: null,
})
const logOf = (rows: SessionRow[]) => ({ sessions: rows, log: {} })

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })
  await settle()
}

let emitAuth: (a: AuthData | null) => void = () => {}

beforeEach(() => {
  localStorage.clear()
  installFakeHistory()
  loadSession.mockReset()
  loadEnrollment.mockReset()
  loadSchedule.mockReset()
  loadSessions.mockReset()
  readCachedSchedule.mockReset()
  loadProfile.mockReset()
  onAuthChange.mockImplementation((cb) => {
    emitAuth = cb
    return () => {}
  })
  // The device holds person u1's plan and owner marker.
  localStorage.setItem('spotter_user_id', 'u1')
  localStorage.setItem('sb-test-auth-token', '{}')
  readCachedSchedule.mockImplementation((id: string) => (id === 'u1' ? schedule : null))
})

afterEach(() => {
  cleanup()
  resetSheets()
  resetEntries()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('cache-first start', () => {
  it('renders the saved plan before any promise resolves, with placeholders for the counts', () => {
    loadSession.mockReturnValue(new Promise(() => {}))
    const { container } = render(<App />)
    expect(screen.getByText('Push day')).toBeTruthy()
    expect(screen.queryByText(/Completed/)).toBeNull()
    expect(container.querySelector('.animate-pulse')).not.toBeNull()
    // Read-only until the session is confirmed.
    expect(container.querySelector('[inert]')).not.toBeNull()
  })

  it('shows a skeleton, not a blank screen, when nothing is saved', () => {
    localStorage.clear()
    loadSession.mockReturnValue(new Promise(() => {}))
    const { container } = render(<App />)
    expect(container.querySelector('[aria-busy="true"] .animate-pulse')).not.toBeNull()
    expect(screen.queryByText('Push day')).toBeNull()
  })

  it('requests enrollment, schedule and sessions together, and never again on a token refresh', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockReturnValue(new Promise(() => {}))
    loadSchedule.mockReturnValue(new Promise(() => {}))
    loadSessions.mockReturnValue(new Promise(() => {}))
    render(<App />)
    await flush()
    // All three started although none has answered.
    expect(loadEnrollment).toHaveBeenCalledTimes(1)
    expect(loadSchedule).toHaveBeenCalledTimes(1)
    expect(loadSessions).toHaveBeenCalledTimes(1)

    act(() => emitAuth(auth('t2')))
    await flush()
    expect(loadEnrollment).toHaveBeenCalledTimes(1)
    expect(loadSchedule).toHaveBeenCalledTimes(1)
    expect(loadSessions).toHaveBeenCalledTimes(1)
  })

  it('replaces the saved plan when enrollment answers removed', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({ ok: true, data: { state: 'removed' } })
    loadSchedule.mockReturnValue(new Promise(() => {}))
    loadSessions.mockReturnValue(new Promise(() => {}))
    render(<App />)
    expect(screen.getByText('Push day')).toBeTruthy()
    await flush()
    expect(screen.queryByText('Push day')).toBeNull()
    expect(screen.getByText('This account has been deactivated.')).toBeTruthy()
  })

  it('replaces the saved plan when the address is not enrolled', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({ ok: true, data: { state: 'unknown' } })
    loadSchedule.mockReturnValue(new Promise(() => {}))
    loadSessions.mockReturnValue(new Promise(() => {}))
    render(<App />)
    await flush()
    expect(screen.queryByText('Push day')).toBeNull()
  })

  it('keeps every session, past 200', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'active', termsVersion: TERMS_VERSION },
    })
    loadSchedule.mockResolvedValue({ ok: true, data: { schedule, fromCache: false } })
    loadSessions.mockResolvedValue({
      ok: true,
      data: logOf(Array.from({ length: 250 }, (_, i) => session(i + 1))),
    })
    render(<App />)
    await flush()
    expect(screen.getByText(/250 workouts/)).toBeTruthy()
  })

  it('keeps the plan when the sessions request fails, with a Retry that asks again', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'active', termsVersion: TERMS_VERSION },
    })
    loadSchedule.mockResolvedValue({ ok: true, data: { schedule, fromCache: false } })
    loadSessions.mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    render(<App />)
    await flush()
    expect(screen.getByText('Push day')).toBeTruthy()
    expect(screen.getByText(/Could not refresh/)).toBeTruthy()

    loadSessions.mockResolvedValueOnce({ ok: true, data: logOf([session(1)]) })
    fireEvent.click(screen.getByText('Retry'))
    await flush()
    expect(loadSessions).toHaveBeenCalledTimes(2)
    expect(screen.queryByText(/Could not refresh/)).toBeNull()
    expect(screen.getByText(/1 workout ·/)).toBeTruthy()
  })

  it('replaces the saved older plan with the too-new screen, whose Reload takes a waiting version', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'active', termsVersion: TERMS_VERSION },
    })
    loadSchedule.mockResolvedValue({ ok: false, error: { kind: 'schedule_too_new' } })
    loadSessions.mockResolvedValue({ ok: true, data: logOf([]) })
    render(<App />)
    expect(screen.getByText('Push day')).toBeTruthy()
    await flush()
    expect(screen.getByText("This version of the app can't show your block.")).toBeTruthy()
    expect(screen.queryByText('Push day')).toBeNull()
    const applyWaiting = vi.spyOn(updateGate, 'applyWaiting').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    expect(applyWaiting).toHaveBeenCalledTimes(1)
    applyWaiting.mockRestore()
  })

  it('does not show the saved plan of another person after sign-in', async () => {
    localStorage.setItem('spotter_user_id', 'other')
    readCachedSchedule.mockImplementation((id: string) => (id === 'other' ? schedule : null))
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockReturnValue(new Promise(() => {}))
    loadSchedule.mockReturnValue(new Promise(() => {}))
    loadSessions.mockReturnValue(new Promise(() => {}))
    render(<App />)
    // Before the session is known the device's own saved plan is drawn ...
    expect(screen.getByText('Push day')).toBeTruthy()
    await flush()
    // ... and once it turns out to belong to someone else it is dropped at once.
    expect(screen.queryByText('Push day')).toBeNull()
  })
})

describe('what the update gate hears off the plan', () => {
  const pending = (): Promise<never> => new Promise(() => {})
  it.each<{ name: string; setup: () => void; heard: WorkoutState }>([
    {
      name: 'a settled screen (block not ready): idle',
      setup: () => {
        // No saved plan, so the plan (and the workout hook's own report) never shows.
        readCachedSchedule.mockReturnValue(null)
        loadSession.mockResolvedValue(auth())
        loadEnrollment.mockResolvedValue({
          ok: true,
          data: { state: 'active', termsVersion: TERMS_VERSION },
        })
        loadSchedule.mockResolvedValue({ ok: false, error: { kind: 'not_found' } })
        loadSessions.mockReturnValue(pending())
      },
      heard: 'idle',
    },
    {
      name: 'a removed account: idle',
      setup: () => {
        loadSession.mockResolvedValue(auth())
        loadEnrollment.mockResolvedValue({ ok: true, data: { state: 'removed' } })
        loadSchedule.mockReturnValue(pending())
        loadSessions.mockReturnValue(pending())
      },
      heard: 'idle',
    },
    {
      name: 'a settled screen with a workout stored: active',
      setup: () => {
        localStorage.setItem('workout_7::active', JSON.stringify({ day: 0, startedAt: Date.now() }))
        loadSession.mockResolvedValue(auth())
        loadEnrollment.mockResolvedValue({ ok: true, data: { state: 'removed' } })
        loadSchedule.mockReturnValue(pending())
        loadSessions.mockReturnValue(pending())
      },
      heard: 'active',
    },
    {
      name: 'not enrolled (the invite code field): unknown',
      setup: () => {
        loadSession.mockResolvedValue(auth())
        loadEnrollment.mockResolvedValue({ ok: true, data: { state: 'unknown' } })
        loadSchedule.mockReturnValue(pending())
        loadSessions.mockReturnValue(pending())
      },
      heard: 'unknown',
    },
    {
      name: 'signed out (sign-in, the code step): unknown',
      setup: () => {
        localStorage.clear()
        readCachedSchedule.mockReturnValue(null)
        loadSession.mockResolvedValue(null)
      },
      heard: 'unknown',
    },
  ])('$name', async ({ setup, heard }) => {
    const setWorkout = vi.spyOn(updateGate, 'setWorkout').mockImplementation(() => {})
    try {
      setup()
      render(<App />)
      await flush()
      expect(setWorkout.mock.calls.at(-1)?.[0]).toBe(heard)
    } finally {
      setWorkout.mockRestore()
    }
  })
})

const activeSetup = (): void => {
  loadSession.mockResolvedValue(auth())
  loadEnrollment.mockResolvedValue({
    ok: true,
    data: { state: 'active', termsVersion: TERMS_VERSION },
  })
  loadSchedule.mockResolvedValue({ ok: true, data: { schedule, fromCache: false } })
  loadSessions.mockResolvedValue({ ok: true, data: logOf([]) })
}

describe('the waiting screen when the connection drops', () => {
  const holding = {
    ok: true,
    data: { state: 'preferences_holding', holdingSubState: 'waiting', termsVersion: TERMS_VERSION },
  }
  const offline = { ok: false, error: { kind: 'offline' } }
  const NOTICE = "Can't reach the server, trying again."

  // The waiting screen is a lazy chunk: load it once with real timers, so the fake ones below never wait on it.
  beforeAll(async () => {
    const noop = (): void => {}
    render(
      <PreferencesHolding sub="waiting" onCheckAgain={noop} onEditAnswers={noop} onLogout={noop} />,
    )
    await screen.findByRole('button', { name: 'Check again' })
    cleanup()
  })

  beforeEach(() => {
    vi.useFakeTimers()
    readCachedSchedule.mockReturnValue(null)
    loadSession.mockResolvedValue(auth())
    loadSchedule.mockResolvedValue({ ok: false, error: { kind: 'not_found' } })
    loadSessions.mockResolvedValue({ ok: true, data: logOf([]) })
    loadEnrollment.mockResolvedValue(holding)
  })
  afterEach(() => vi.useRealTimers())

  const later = async (ms: number): Promise<void> => {
    await act(async () => void vi.advanceTimersByTime(ms))
    await flush()
  }
  const waiting = () =>
    screen.queryByText('Your answers are saved and your first block is being prepared.')

  it('keeps the screen and keeps polling when a background check fails, then clears the notice', async () => {
    render(<App />)
    await flush()
    expect(waiting()).not.toBeNull()
    expect(loadEnrollment).toHaveBeenCalledTimes(1)

    loadEnrollment.mockResolvedValue(offline)
    await later(6_000)
    expect(loadEnrollment).toHaveBeenCalledTimes(2)
    expect(waiting()).not.toBeNull()
    expect(screen.getByText(NOTICE)).toBeTruthy()
    expect(screen.queryByRole('heading', { name: "Can't reach the server." })).toBeNull()

    // Still polling, with a longer wait each time.
    await later(9_000)
    expect(loadEnrollment).toHaveBeenCalledTimes(3)
    await later(13_600)
    expect(loadEnrollment).toHaveBeenCalledTimes(4)
    expect(waiting()).not.toBeNull()

    loadEnrollment.mockResolvedValue(holding)
    await later(21_000)
    expect(loadEnrollment.mock.calls.length).toBeGreaterThan(4)
    expect(screen.queryByText(NOTICE)).toBeNull()
    expect(waiting()).not.toBeNull()
  })

  it('shows the notice when a manual Check again fails, and the error screen only after a second one', async () => {
    render(<App />)
    await flush()
    loadEnrollment.mockResolvedValue(offline)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await flush()
    expect(screen.getByText(NOTICE)).toBeTruthy()
    expect(waiting()).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await flush()
    expect(screen.getByRole('heading', { name: "Can't reach the server." })).toBeTruthy()
    expect(waiting()).toBeNull()
  })

  it('a successful check between two failed manual ones starts the count again', async () => {
    render(<App />)
    await flush()
    loadEnrollment.mockResolvedValue(offline)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await flush()
    loadEnrollment.mockResolvedValue(holding)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await flush()
    expect(screen.queryByText(NOTICE)).toBeNull()
    loadEnrollment.mockResolvedValue(offline)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await flush()
    expect(waiting()).not.toBeNull()
  })

  it('still shows the error screen when the very first load fails', async () => {
    loadEnrollment.mockResolvedValue(offline)
    render(<App />)
    await flush()
    expect(screen.getByRole('heading', { name: "Can't reach the server." })).toBeTruthy()
  })
})

describe('another person signing in', () => {
  it('never draws the previous person plan, not even for one render', async () => {
    loadSession.mockResolvedValue(null)
    loadEnrollment.mockReturnValue(new Promise(() => {}))
    loadSchedule.mockReturnValue(new Promise(() => {}))
    loadSessions.mockReturnValue(new Promise(() => {}))
    render(<App />)
    await flush()
    expect(screen.getByText('sign in as the other person')).toBeTruthy()
    let planRenders = 0
    const previous = options.diffed
    options.diffed = (vnode) => {
      if (vnode.type === DayCard) planRenders += 1
      previous?.(vnode)
    }
    try {
      fireEvent.click(screen.getByText('sign in as the other person'))
      await flush()
    } finally {
      if (previous) options.diffed = previous
      else Reflect.deleteProperty(options, 'diffed')
    }
    expect(planRenders).toBe(0)
    expect(screen.queryByText('Push day')).toBeNull()
  })

  it('draws no saved plan while the session is unknown and none is stored', () => {
    localStorage.removeItem('sb-test-auth-token')
    loadSession.mockReturnValue(new Promise(() => {}))
    render(<App />)
    expect(screen.queryByText('Push day')).toBeNull()
  })
})

describe('Start waits for the server', () => {
  it('is disabled with a hint while the plan is the saved copy, then enabled', async () => {
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'active', termsVersion: TERMS_VERSION },
    })
    let answer: (v: unknown) => void = () => {}
    loadSchedule.mockReturnValue(new Promise((r) => (answer = r)))
    loadSessions.mockResolvedValue({ ok: true, data: logOf([]) })
    render(<App />)
    await flush()
    const start = screen.getByText('Start') as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(screen.getByText('Updating your block…')).toBeTruthy()
    await act(async () => {
      answer({ ok: true, data: { schedule, fromCache: false } })
      await Promise.resolve()
    })
    await flush()
    expect((screen.getByText('Start') as HTMLButtonElement).disabled).toBe(false)
  })

  // The block ended on 28 January; today is 1 February, so it is overdue. Only a server answer can
  // say no newer block exists: the device copy served offline never shows the late card.
  it.each([
    [
      'works offline: a saved plan served from the cache enables Start, without the late card',
      true,
    ],
    ['a plan the server sent today enables Start and shows the late card', false],
  ])('%s', async (_, fromCache) => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 1, 1, 12))
    loadSession.mockResolvedValue(auth())
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'active', termsVersion: TERMS_VERSION },
    })
    loadSchedule.mockResolvedValue({ ok: true, data: { schedule, fromCache } })
    loadSessions.mockResolvedValue({ ok: true, data: logOf([]) })
    render(<App />)
    await flush()
    expect((screen.getByText('Start') as HTMLButtonElement).disabled).toBe(false)
    await vi.dynamicImportSettled()
    await flush()
    const late = screen.queryByRole('heading', { name: 'Your next block is late' })
    expect(late === null).toBe(fromCache)
  })
})

describe('the page while a workout is active', () => {
  it('pads the bottom by the whole bar stack, and not otherwise', async () => {
    activeSetup()
    const { container } = render(<App />)
    await flush()
    expect(container.querySelector('.workout-active-pad')).toBeNull()
    fireEvent.click(screen.getByText('Start'))
    await flush()
    expect(container.querySelector('.workout-active-pad')).not.toBeNull()
  })
})

describe('Back away from the plan', () => {
  it('the preferences page owns one entry: Back and its button both return to the workout', async () => {
    activeSetup()
    loadProfile.mockResolvedValue({ ok: true, data: { profile: null } })
    const fake = installFakeHistory()
    render(<App />)
    await flush()
    fireEvent.click(screen.getByText('Start'))
    await flush()
    expect(fake.index).toBe(1)

    const openPreferences = async (): Promise<void> => {
      fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
      await flush()
      fireEvent.click(screen.getByText('Preferences'))
      await flush()
      expect(await screen.findByRole('heading', { name: 'Update preferences' })).toBeTruthy()
      await flush()
    }

    // The system Back closes the page and leaves the workout running, with no sheet.
    await openPreferences()
    expect(fake.index).toBe(2)
    fake.back()
    await flush()
    expect(screen.queryByText('End workout?')).toBeNull()
    expect(screen.getByText('Done')).toBeTruthy()
    expect(fake.index).toBe(1)

    // The page's own Back button does the same, and leaves no entry behind.
    await openPreferences()
    fireEvent.click(screen.getByRole('button', { name: 'Back to workouts' }))
    await flush()
    expect(screen.getByText('Done')).toBeTruthy()
    expect(screen.queryByText('End workout?')).toBeNull()
    expect(fake.index).toBe(1)
    fake.back()
    await flush()
    expect(screen.getByText('End workout?')).toBeTruthy()
  })

  it('a restored workout for a person who turns out removed does not trap Back', async () => {
    localStorage.setItem(
      'workout_7::active',
      JSON.stringify({ day: 0, startedAt: Date.now() - 60_000 }),
    )
    loadSession.mockResolvedValue(auth())
    let answer: (v: unknown) => void = () => {}
    loadEnrollment.mockReturnValue(new Promise((r) => (answer = r)))
    loadSchedule.mockReturnValue(new Promise(() => {}))
    loadSessions.mockReturnValue(new Promise(() => {}))
    const fake = installFakeHistory()
    render(<App />)
    await flush()
    await act(async () => {
      answer({ ok: true, data: { state: 'removed' } })
      await Promise.resolve()
    })
    await flush()
    expect(screen.getByText('This account has been deactivated.')).toBeTruthy()
    fake.back()
    await flush()
    expect(screen.queryByText('End workout?')).toBeNull()
    fake.back()
    await flush()
    expect(screen.queryByText('End workout?')).toBeNull()
    expect(fake.index).toBe(0)
  })
})

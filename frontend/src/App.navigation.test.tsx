import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import doc from '../../docs/ux/information-architecture.md?raw'
import { App } from './App'
import type { AuthData } from './auth'
import { TERMS_VERSION } from './constants/copy'
import { resetEntries } from './nav'
import { resetSheets } from './sheets'
import { type FakeHistory, installFakeHistory, settle } from './testing/fakeHistory'
import type { Schedule, SessionRow } from './types'

const loadSession = vi.fn<() => Promise<AuthData | null>>()
const signOut = vi.fn(async () => {})
vi.mock('./auth', () => ({
  loadSession: () => loadSession(),
  onAuthChange: () => () => {},
  signOut: (...a: unknown[]) => signOut(...(a as [])),
  requestEmailCode: vi.fn(),
  verifyEmailCode: vi.fn(),
  signInWithGoogleToken: vi.fn(),
}))
vi.mock('./components/AuthGate', () => ({
  AuthGate: () => <p>sign-in screen</p>,
}))
vi.mock('./googleSignIn', () => ({ renderGoogleButton: vi.fn(), loadGoogle: vi.fn() }))

const loadEnrollment = vi.fn()
const loadSchedule = vi.fn()
const loadSessions = vi.fn()
const loadProfile = vi.fn()
const logSession = vi.fn()
const rateSession = vi.fn()
vi.mock('./data', () => ({
  data: {
    loadEnrollment: () => loadEnrollment(),
    loadSchedule: (...a: unknown[]) => loadSchedule(...a),
    loadSessions: () => loadSessions(),
    readCachedSchedule: () => null,
    loadProfile: () => loadProfile(),
    logSession: (...a: unknown[]) => logSession(...a),
    rateSession: (...a: unknown[]) => rateSession(...a),
    loadLastSets: async () => ({ ok: true, data: {} }),
    loadAllSets: async () => ({ ok: true, data: [] }),
    readCachedGuidance: () => null,
    loadGuidance: async () => ({ ok: false, error: { kind: 'offline' } }),
  },
  newClientId: () => 'client-id-test',
}))

const schedule: Schedule = {
  title: 'Workout 7',
  from_date: '2026-01-01',
  to_date: '2026-01-28',
  days: [
    {
      title: 'Push day',
      exercises: [{ name: 'Bench', prescription: '3 / 8', rest: '90s' }],
    },
    { title: 'Pull day', exercises: [{ name: 'Row', prescription: '3 / 10', rest: '90s' }] },
  ],
}
const user: AuthData = {
  access_token: 't',
  refresh_token: 'r',
  expires_at: 0,
  token_type: 'bearer',
  user: { id: 'u1', email: 'ana@example.com' },
}
const lastSession: SessionRow = {
  id: 1,
  workout: 'Workout 7',
  day: 'Push day',
  duration_seconds: 1800,
  logged_at: new Date().toISOString(),
  effort: 3,
  user_id: 'u1',
  exercise_end_at: null,
}

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })
  await settle()
}

const activeSetup = (sessions: SessionRow[] = []): void => {
  loadSession.mockResolvedValue(user)
  loadEnrollment.mockResolvedValue({
    ok: true,
    data: { state: 'active', name: 'Ana', termsVersion: TERMS_VERSION },
  })
  loadSchedule.mockResolvedValue({ ok: true, data: { schedule, fromCache: false } })
  loadSessions.mockResolvedValue({ ok: true, data: { sessions, log: {} } })
  logSession.mockResolvedValue({ ok: true, data: { id: 9 } })
  rateSession.mockResolvedValue({ ok: true, data: undefined })
  loadProfile.mockResolvedValue({ ok: true, data: { profile: null } })
}

let fake: FakeHistory

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('cebola_user_id', 'u1')
  localStorage.setItem('sb-test-auth-token', '{}')
  for (const m of [loadSession, loadEnrollment, loadSchedule, loadSessions, loadProfile]) {
    m.mockReset()
  }
  logSession.mockReset()
  rateSession.mockReset()
  signOut.mockClear()
  vi.stubGlobal('confirm', () => true)
  fake = installFakeHistory()
})

afterEach(() => {
  cleanup()
  resetSheets()
  resetEntries()
  vi.unstubAllGlobals()
})

const tabBar = (): HTMLElement | null => screen.queryByRole('navigation', { name: 'Main' })
const tab = (name: string): HTMLElement => {
  const bar = tabBar()
  if (!bar) throw new Error('no tab bar')
  return within(bar).getByRole('button', { name })
}

describe('the hash router', () => {
  it('defaults to Today and writes #/today in place', async () => {
    activeSetup()
    render(<App />)
    await flush()
    expect(fake.hash).toBe('#/today')
    expect(tab('Today').getAttribute('aria-current')).toBe('page')
    expect(fake.length).toBe(1)
  })

  it('falls back to Today for an unknown hash', async () => {
    activeSetup()
    fake = installFakeHistory({ entries: [{ state: null, hash: '#/nope' }] })
    render(<App />)
    await flush()
    expect(fake.hash).toBe('#/today')
    expect(screen.getByText('Push day')).toBeTruthy()
  })

  it('opens on the route in the address', async () => {
    activeSetup()
    fake = installFakeHistory({ entries: [{ state: null, hash: '#/plan' }] })
    render(<App />)
    await flush()
    expect(screen.getByText(/2 workouts/)).toBeTruthy()
    expect(tab('Plan').getAttribute('aria-current')).toBe('page')
  })

  it('switching tabs replaces the entry: the history never grows', async () => {
    activeSetup()
    render(<App />)
    await flush()
    for (const name of ['Plan', 'Progress', 'Today', 'Plan', 'Today']) {
      fireEvent.click(tab(name))
      await flush()
    }
    expect(fake.length).toBe(1)
    expect(fake.index).toBe(0)
    expect(fake.hash).toBe('#/today')
  })

  it('follows an edited address and Back to the entry before it', async () => {
    activeSetup()
    render(<App />)
    await flush()
    fake.editHash('#/progress')
    await flush()
    expect(await screen.findByRole('tab', { name: 'History' })).toBeTruthy()
    expect(tab('Progress').getAttribute('aria-current')).toBe('page')
    fake.back()
    await flush()
    expect(screen.getByText('Push day')).toBeTruthy()
    expect(tab('Today').getAttribute('aria-current')).toBe('page')
    fake.forward()
    await flush()
    expect(await screen.findByRole('tab', { name: 'History' })).toBeTruthy()
  })

  it('a route change keeps a workout in progress and does not ask to end it', async () => {
    activeSetup()
    render(<App />)
    await flush()
    fireEvent.click(screen.getAllByText('Start')[0] as HTMLElement)
    await flush()
    expect(fake.index).toBe(1)
    fireEvent.click(tab('Plan'))
    await flush()
    expect(screen.queryByText('End workout?')).toBeNull()
    expect(fake.index).toBe(1)
    fake.editHash('#/progress')
    await flush()
    expect(screen.queryByText('End workout?')).toBeNull()
    fireEvent.click(tab('Today'))
    await flush()
    expect(screen.getByText('Done')).toBeTruthy()
  })

  it('an edited address does not close an open sheet', async () => {
    activeSetup()
    const { container } = render(<App />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    await flush()
    expect(container.querySelector('dialog')?.open).toBe(true)
    fake.editHash('#/plan')
    await flush()
    expect(container.querySelector('dialog')?.open).toBe(true)
    expect(screen.getByText('Preferences')).toBeTruthy()
  })
})

describe('the tab bar', () => {
  it('is a labelled nav with three 44 px tabs and the current one marked', async () => {
    activeSetup()
    render(<App />)
    await flush()
    const bar = tabBar() as HTMLElement
    expect(bar.tagName).toBe('NAV')
    const buttons = within(bar).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['Today', 'Plan', 'Progress'])
    for (const b of buttons) expect(b.className).toContain('min-h-11')
    expect(buttons.filter((b) => b.getAttribute('aria-current') === 'page')).toHaveLength(1)
    expect(bar.className).toContain('tab-bar')
  })

  it('is not on the sign-in screen', async () => {
    loadSession.mockResolvedValue(null)
    render(<App />)
    await flush()
    expect(screen.getByText('sign-in screen')).toBeTruthy()
    expect(tabBar()).toBeNull()
  })

  it('is not on the onboarding form', async () => {
    activeSetup()
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'needs_preferences', termsVersion: TERMS_VERSION },
    })
    loadSchedule.mockResolvedValue({ ok: false, error: { kind: 'not_found' } })
    render(<App />)
    await flush()
    expect(tabBar()).toBeNull()
  })

  it('is not on a blocked screen', async () => {
    activeSetup()
    loadEnrollment.mockResolvedValue({ ok: true, data: { state: 'removed' } })
    render(<App />)
    await flush()
    expect(screen.getByText('This account has been deactivated.')).toBeTruthy()
    expect(tabBar()).toBeNull()
  })
})

describe('the Settings sheet', () => {
  const openSettings = async (): Promise<void> => {
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    await flush()
  }

  it('is opened by the avatar, which shows the first letter of the name', async () => {
    activeSetup()
    render(<App />)
    await flush()
    expect(screen.getByRole('button', { name: 'Settings' }).textContent).toBe('A')
    await openSettings()
    expect(screen.getByText('ana@example.com')).toBeTruthy()
    expect(screen.getByText('Version 0.0.0-test')).toBeTruthy()
  })

  it('Preferences opens the preferences form and closes the sheet', async () => {
    activeSetup()
    const { container } = render(<App />)
    await flush()
    await openSettings()
    fireEvent.click(screen.getByText('Preferences'))
    await flush()
    expect(await screen.findByRole('heading', { name: 'Update preferences' })).toBeTruthy()
    expect(container.querySelector('dialog')?.open).toBe(false)
  })

  it('Privacy shows the privacy page on #/privacy, with no tab marked', async () => {
    activeSetup()
    render(<App />)
    await flush()
    await openSettings()
    fireEvent.click(screen.getByText('Privacy'))
    await flush()
    expect(fake.hash).toBe('#/privacy')
    expect(screen.getByRole('heading', { name: 'Privacy' })).toBeTruthy()
    expect(
      within(tabBar() as HTMLElement)
        .getAllByRole('button')
        .some((b) => b.getAttribute('aria-current') === 'page'),
    ).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Back to Today' }))
    await flush()
    expect(fake.hash).toBe('#/today')
    expect(fake.index).toBe(0)
  })

  it.each([
    ['Plan', '#/plan'],
    ['Progress', '#/progress'],
  ])('Back from Privacy returns to %s: the page button', async (name, hash) => {
    activeSetup()
    render(<App />)
    await flush()
    fireEvent.click(tab(name))
    await flush()
    await openSettings()
    fireEvent.click(screen.getByText('Privacy'))
    await flush()
    expect(fake.hash).toBe('#/privacy')
    fireEvent.click(screen.getByRole('button', { name: `Back to ${name}` }))
    await flush()
    expect(fake.hash).toBe(hash)
    expect(fake.index).toBe(0)
    expect(tab(name).getAttribute('aria-current')).toBe('page')
  })

  it.each([
    ['Today', '#/today'],
    ['Plan', '#/plan'],
    ['Progress', '#/progress'],
  ])('system Back from Privacy returns to %s and leaves no entry', async (name, hash) => {
    activeSetup()
    const { container } = render(<App />)
    await flush()
    fireEvent.click(tab(name))
    await flush()
    const base = fake.index
    await openSettings()
    expect(fake.index).toBe(base + 1)
    fireEvent.click(screen.getByText('Privacy'))
    await flush()
    expect(fake.hash).toBe('#/privacy')
    // The sheet's entry is gone and the page owns exactly one.
    expect(fake.index).toBe(base + 1)
    expect((fake.state as { page?: boolean }).page).toBe(true)
    fake.back()
    await flush()
    expect(fake.index).toBe(base)
    expect(fake.hash).toBe(hash)
    expect(tab(name).getAttribute('aria-current')).toBe('page')
    expect(container.querySelector('dialog')?.open).toBe(false)
    expect(screen.queryByRole('heading', { name: 'Privacy' })).toBeNull()
  })

  it('lists the glossary terms under Help and glossary', async () => {
    activeSetup()
    render(<App />)
    await flush()
    await openSettings()
    fireEvent.click(screen.getByRole('button', { name: 'Help and glossary' }))
    for (const term of ['Block', 'Workout', 'Exercise', 'Set', 'Sets × reps', 'Effort', 'Rest']) {
      expect(screen.getByText(term, { selector: 'dt' })).toBeTruthy()
    }
  })

  it('Sign out signs the person out', async () => {
    activeSetup()
    vi.stubGlobal('location', { ...window.location, hash: '#/today', reload: vi.fn() })
    render(<App />)
    await flush()
    await openSettings()
    fireEvent.click(screen.getByText('Sign out'))
    await flush()
    expect(signOut).toHaveBeenCalled()
  })

  it('replaces the "..." menu and the Stats icon in the header', async () => {
    activeSetup()
    render(<App />)
    await flush()
    expect(screen.queryByText('···')).toBeNull()
    expect(screen.queryByRole('img', { name: 'Stats' })).toBeNull()
    expect(within(screen.getByRole('banner')).getAllByRole('button')).toHaveLength(1)
  })
})

// The ten things a person does, and the taps each takes from launch (see
// docs/ux/information-architecture.md; the table there must say the same).
const TAPS: Record<string, number> = {
  "start today's workout": 1,
  'see what is next': 0,
  'log a workout': 2,
  'rate effort': 1,
  'see last session': 0,
  'see progress': 1,
  'open the block plan': 1,
  "find an exercise's how-to": 2,
  'change a preference': 2,
  'sign out': 2,
}

describe('the ten tasks, counted in taps from launch', () => {
  let taps = 0
  const tap = (el: Element): void => {
    taps += 1
    fireEvent.click(el)
  }
  beforeEach(() => {
    taps = 0
  })

  it("start today's workout", async () => {
    activeSetup()
    render(<App />)
    await flush()
    tap(screen.getAllByText('Start')[0] as HTMLElement)
    await flush()
    expect(screen.getByText('Done')).toBeTruthy()
    expect(taps).toBe(TAPS["start today's workout"])
  })

  it('see what is next', async () => {
    activeSetup()
    render(<App />)
    await flush()
    expect(screen.getByText('Next up')).toBeTruthy()
    expect(taps).toBe(TAPS['see what is next'])
  })

  it('log a workout', async () => {
    activeSetup()
    render(<App />)
    await flush()
    tap(screen.getAllByText('Start')[0] as HTMLElement)
    await flush()
    tap(screen.getByText('Done'))
    await flush()
    expect(logSession).toHaveBeenCalledTimes(1)
    expect(taps).toBe(TAPS['log a workout'])
  })

  it('rate effort (the sheet opens by itself after Done)', async () => {
    activeSetup()
    render(<App />)
    await flush()
    // The task is counted from the finished workout (see the document): get there through tap(),
    // then start counting.
    tap(screen.getAllByText('Start')[0] as HTMLElement)
    await flush()
    tap(screen.getByText('Done'))
    await flush()
    taps = 0
    tap(screen.getByText('Hard'))
    await flush()
    expect(rateSession).toHaveBeenCalledWith(9, 4)
    expect(taps).toBe(TAPS['rate effort'])
  })

  it('see last session (the day row says when it was done, with no tap)', async () => {
    activeSetup([lastSession])
    render(<App />)
    await flush()
    expect(screen.getByText('1 exercise · today')).toBeTruthy()
    expect(taps).toBe(TAPS['see last session'])
  })

  it('see progress', async () => {
    activeSetup([lastSession])
    render(<App />)
    await flush()
    tap(tab('Progress'))
    await flush()
    expect(await screen.findByRole('tab', { name: 'History' })).toBeTruthy()
    expect(taps).toBe(TAPS['see progress'])
  })

  it('open the block plan', async () => {
    activeSetup()
    render(<App />)
    await flush()
    tap(tab('Plan'))
    await flush()
    expect(screen.getByText(/2 workouts/)).toBeTruthy()
    expect(taps).toBe(TAPS['open the block plan'])
  })

  it("find an exercise's how-to (show exercises, then How to)", async () => {
    activeSetup()
    render(<App />)
    await flush()
    tap(screen.getAllByText('Show exercises')[0] as HTMLElement)
    await flush()
    tap(screen.getAllByRole('button', { name: /^How to/ })[0] as HTMLElement)
    await flush()
    // The guidance chunk loads on the first tap; with no guidance on the device the sheet still answers.
    expect(await screen.findByText('Search YouTube')).toBeTruthy()
    expect(taps).toBe(TAPS["find an exercise's how-to"])
  })

  it('change a preference', async () => {
    activeSetup()
    render(<App />)
    await flush()
    tap(screen.getByRole('button', { name: 'Settings' }))
    await flush()
    tap(screen.getByText('Preferences'))
    await flush()
    expect(await screen.findByRole('heading', { name: 'Update preferences' })).toBeTruthy()
    expect(taps).toBe(TAPS['change a preference'])
  })

  it('sign out', async () => {
    activeSetup()
    vi.stubGlobal('location', { ...window.location, hash: '#/today', reload: vi.fn() })
    render(<App />)
    await flush()
    tap(screen.getByRole('button', { name: 'Settings' }))
    await flush()
    tap(screen.getByText('Sign out'))
    await flush()
    expect(signOut).toHaveBeenCalled()
    expect(taps).toBe(TAPS['sign out'])
  })

  it('no task takes more than two taps, and the document says the same numbers', () => {
    for (const count of Object.values(TAPS)) expect(count).toBeLessThanOrEqual(2)
    const rows = [...doc.matchAll(/^\|\s*([^|]+?)\s*\|\s*(\d)\s*\|/gm)].map(
      (m) => [m[1] ?? '', Number(m[2])] as const,
    )
    const documented = new Map(rows.map(([name, n]) => [name.toLowerCase(), n]))
    for (const [name, count] of Object.entries(TAPS)) {
      expect(documented.get(name), name).toBe(count)
    }
  })
})

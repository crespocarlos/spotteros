// The privacy notice before sign-in, the invite code, export and delete, through the App.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App'
import type { AuthData } from './auth'
import { resetEntries } from './nav'
import { DELETION_RETENTION } from './operator'
import { resetSheets } from './sheets'
import { installFakeHistory, settle } from './testing/fakeHistory'
import type { Schedule } from './types'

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
vi.mock('./components/AuthGate', () => ({ AuthGate: () => <p>sign-in screen</p> }))
vi.mock('./googleSignIn', () => ({ renderGoogleButton: vi.fn(), loadGoogle: vi.fn() }))

const loadEnrollment = vi.fn()
const loadSchedule = vi.fn()
const loadSessions = vi.fn()
const loadProfile = vi.fn()
const loadAllSets = vi.fn(async () => ({ ok: true, data: [] as unknown[] }))
vi.mock('./data', () => ({
  data: {
    loadEnrollment: () => loadEnrollment(),
    loadSchedule: (...a: unknown[]) => loadSchedule(...a),
    loadSessions: () => loadSessions(),
    readCachedSchedule: () => null,
    loadProfile: () => loadProfile(),
    logSession: vi.fn(),
    rateSession: vi.fn(),
    loadLastSets: async () => ({ ok: true, data: {} }),
    loadAllSets: () => loadAllSets(),
    readCachedGuidance: () => null,
    loadGuidance: async () => ({ ok: false, error: { kind: 'offline' } }),
  },
  newClientId: () => 'client-id-test',
}))

const redeemInvite = vi.fn()
const exportMyData = vi.fn()
const deleteMyAccount = vi.fn()
vi.mock('./accountApi', () => ({
  accountApi: {
    redeemInvite: (...a: unknown[]) => redeemInvite(...a),
    exportMyData: () => exportMyData(),
    deleteMyAccount: () => deleteMyAccount(),
  },
}))

const schedule: Schedule = {
  title: 'Workout 7',
  from_date: '2026-01-01',
  to_date: '2026-01-28',
  days: [{ title: 'Push day', exercises: [{ name: 'Bench', prescription: '3 / 8', rest: '90s' }] }],
}
const user: AuthData = {
  access_token: 't',
  refresh_token: 'r',
  expires_at: 0,
  token_type: 'bearer',
  user: { id: 'u1', email: 'ana@example.com' },
}

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 8; i++) await Promise.resolve()
  })
  await settle()
}

const signedIn = (enrollment: Record<string, unknown>): void => {
  loadSession.mockResolvedValue(user)
  loadEnrollment.mockResolvedValue({ ok: true, data: enrollment })
  loadSchedule.mockResolvedValue({ ok: true, data: { schedule, fromCache: false } })
  loadSessions.mockResolvedValue({ ok: true, data: { sessions: [], log: {} } })
  loadProfile.mockResolvedValue({ ok: true, data: { profile: null } })
}

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('spotter_user_id', 'u1')
  localStorage.setItem('sb-test-auth-token', '{}')
  for (const m of [loadSession, loadEnrollment, loadSchedule, loadSessions, loadProfile])
    m.mockReset()
  for (const m of [redeemInvite, exportMyData, deleteMyAccount, signOut]) m.mockReset()
  signOut.mockImplementation(async () => {})
  installFakeHistory()
})
afterEach(() => {
  vi.restoreAllMocks()
  cleanup()
  resetSheets()
  resetEntries()
  vi.unstubAllGlobals()
})

describe('the privacy notice before sign-in', () => {
  it('#/privacy shows the notice, the processors and the disclaimer without a session, and Back returns to sign-in', async () => {
    loadSession.mockResolvedValue(null)
    installFakeHistory({ entries: [{ state: null, hash: '#/privacy' }] })
    render(<App />)
    await flush()
    expect(screen.getByRole('heading', { name: 'Privacy' })).toBeTruthy()
    expect(await screen.findByText('Not medical advice')).toBeTruthy()
    for (const name of ['Supabase', 'Netlify', 'Anthropic', 'Google', 'YouTube']) {
      expect(screen.getAllByText(new RegExp(name)).length, name).toBeGreaterThan(0)
    }
    expect(screen.getByText(DELETION_RETENTION)).toBeTruthy()
    expect(screen.getByText('Export my data', { exact: false })).toBeTruthy()
    expect(screen.queryByText('sign-in screen')).toBeNull()
  })
})

describe('an invite code', () => {
  const notEnrolled = (): void => {
    signedIn({ state: 'unknown' })
  }
  it('is offered on the not-enrolled screen, tells a wrong code apart, and joins on a good one', async () => {
    notEnrolled()
    render(<App />)
    await flush()
    fireEvent.click(await screen.findByRole('button', { name: 'Have an invite code?' }))
    const field = await screen.findByLabelText('Invite code')
    redeemInvite.mockResolvedValueOnce({
      ok: true,
      data: { joined: false, reason: 'invalid_code' },
    })
    fireEvent.input(field, { target: { value: 'aaaa-bbbb' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await flush()
    expect(redeemInvite).toHaveBeenCalledWith('aaaa-bbbb')
    expect(screen.getByText(/wrong, already used or expired/)).toBeTruthy()
    redeemInvite.mockResolvedValueOnce({ ok: true, data: { joined: true } })
    loadEnrollment.mockResolvedValue({
      ok: true,
      data: { state: 'needs_preferences' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await flush()
    expect(loadEnrollment.mock.calls.length).toBeGreaterThan(1)
    expect(screen.queryByText(/isn't on the list/)).toBeNull()
  })

  it('says how long to wait after too many tries, and asks for a code before sending one', async () => {
    notEnrolled()
    render(<App />)
    await flush()
    fireEvent.click(await screen.findByRole('button', { name: 'Have an invite code?' }))
    await screen.findByLabelText('Invite code')
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await flush()
    expect(screen.getByText('Enter the code you were given.')).toBeTruthy()
    expect(redeemInvite).not.toHaveBeenCalled()
    redeemInvite.mockResolvedValue({
      ok: true,
      data: { joined: false, reason: 'too_many_attempts' },
    })
    fireEvent.input(screen.getByLabelText('Invite code'), { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await flush()
    expect(screen.getByText(/Wait an hour/)).toBeTruthy()
  })

  it('makes the code the main action, focuses the field, and announces a refusal', async () => {
    notEnrolled()
    render(<App />)
    await flush()
    expect(screen.getByText(/Have an invite code\? Enter it below/)).toBeTruthy()
    fireEvent.click(await screen.findByRole('button', { name: 'Have an invite code?' }))
    const field = await screen.findByLabelText('Invite code')
    expect(document.activeElement).toBe(field)
    redeemInvite.mockResolvedValue({ ok: true, data: { joined: false, reason: 'invalid_code' } })
    fireEvent.input(field, { target: { value: 'x' } })
    fireEvent.click(screen.getByRole('button', { name: 'Join' }))
    await flush()
    expect(screen.getByRole('alert').textContent).toMatch(/wrong, already used or expired/)
  })
})

describe('export and delete in Settings', () => {
  const openAccount = async (row: string): Promise<void> => {
    signedIn({ state: 'active', name: 'Ana' })
    render(<App />)
    await flush()
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }))
    await flush()
    fireEvent.click(screen.getByText(row))
    await flush()
  }

  it('Export my data asks the browser to download one JSON file, does not claim it was saved, and shows the text to copy', async () => {
    const click = vi.fn()
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = vi.fn()
    const realCreate = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const el = realCreate(tag)
      if (tag === 'a') el.click = click
      return el
    })
    exportMyData.mockResolvedValue({ ok: true, data: { account: { id: 'ana' }, tables: {} } })
    await openAccount('Export my data')
    fireEvent.click(await screen.findByRole('button', { name: 'Download my data' }))
    await flush()
    expect(exportMyData).toHaveBeenCalledTimes(1)
    expect(click).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('status').textContent).toBe(
      'Your browser was asked to save the file. If nothing happened, copy it from the box below.',
    )
    const box = screen.getByLabelText('Your data as text') as HTMLTextAreaElement
    expect(box.readOnly).toBe(true)
    expect(JSON.parse(box.value)).toEqual({ account: { id: 'ana' }, tables: {} })
  })

  it('Download workouts as CSV writes one row per set from the sessions and sets, kilograms and pounds', async () => {
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = vi.fn()
    await openAccount('Export my data')
    loadSessions.mockResolvedValue({
      ok: true,
      data: {
        sessions: [
          {
            id: 5,
            workout: 'Workout 7',
            day: 'Push day',
            logged_at: '2026-01-02T10:00:00.000Z',
            effort: 3,
          },
        ],
        log: {},
      },
    })
    loadAllSets.mockResolvedValueOnce({
      ok: true,
      data: [
        {
          session_id: 5,
          exercise_key: 'pull-up',
          set_index: 1,
          weight_kg: 10,
          reps: 8,
          seconds: null,
          rpe: null,
        },
      ],
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Download workouts as CSV' }))
    await flush()
    expect(exportMyData).not.toHaveBeenCalled()
    const box = screen.getByLabelText('Your data as text') as HTMLTextAreaElement
    expect(box.value.split('\r\n').slice(0, 2)).toEqual([
      'date,block,workout,exercise,exercise_id,set,weight_kg,weight_lb,reps,seconds,rpe,effort',
      '2026-01-02,Workout 7,Push day,Pull up,pull-up,1,10,22,8,,,3',
    ])
  })

  it('where the browser can share files it shares them, and says saved only once that resolved', async () => {
    const share = vi.fn(async () => {})
    const canShare = vi.fn(() => true)
    Object.assign(navigator, { share, canShare })
    exportMyData.mockResolvedValue({ ok: true, data: { account: {}, tables: {} } })
    try {
      await openAccount('Export my data')
      fireEvent.click(await screen.findByRole('button', { name: 'Download my data' }))
      await flush()
      expect(share).toHaveBeenCalledTimes(1)
      const files = (share.mock.calls[0] as unknown as [{ files: File[] }])[0].files
      expect(files[0]?.type).toBe('application/json')
      expect(files[0]?.name).toMatch(/^spotter-data-\d{4}-\d\d-\d\d\.json$/)
      expect(screen.getByRole('status').textContent).toMatch(/^Saved as spotter-data-/)
      expect(screen.queryByLabelText('Your data as text')).toBeNull()
    } finally {
      Reflect.deleteProperty(navigator, 'share')
      Reflect.deleteProperty(navigator, 'canShare')
    }
  })

  it('a refused share falls back to the download and the text, and a closed share sheet claims nothing', async () => {
    const canShare = vi.fn(() => true)
    const share = vi.fn(async () => {
      throw new DOMException('closed', 'AbortError')
    })
    Object.assign(navigator, { share, canShare })
    exportMyData.mockResolvedValue({ ok: true, data: { account: {}, tables: {} } })
    try {
      await openAccount('Export my data')
      fireEvent.click(await screen.findByRole('button', { name: 'Download my data' }))
      await flush()
      expect(screen.queryByRole('status')).toBeNull()
      expect(screen.queryByLabelText('Your data as text')).toBeNull()
      share.mockImplementation(async () => {
        throw new DOMException('too late', 'NotAllowedError')
      })
      URL.createObjectURL = () => 'blob:x'
      URL.revokeObjectURL = vi.fn()
      fireEvent.click(screen.getByRole('button', { name: 'Download my data' }))
      await flush()
      expect(screen.getByLabelText('Your data as text')).toBeTruthy()
      expect(screen.getByRole('status').textContent).toMatch(/If nothing happened/)
    } finally {
      Reflect.deleteProperty(navigator, 'share')
      Reflect.deleteProperty(navigator, 'canShare')
    }
  })

  it('Delete my account needs the word delete, then deletes and signs out', async () => {
    deleteMyAccount.mockResolvedValue({ ok: true, data: { authDeleted: true } })
    await openAccount('Delete my account')
    fireEvent.click(await screen.findByRole('button', { name: 'Delete my account and data' }))
    await flush()
    expect(deleteMyAccount).not.toHaveBeenCalled()
    expect(screen.getByText('Type delete to confirm.')).toBeTruthy()
    fireEvent.input(screen.getByLabelText('Type delete to confirm'), {
      target: { value: ' Delete ' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account and data' }))
    await flush()
    expect(deleteMyAccount).toHaveBeenCalledTimes(1)
    expect(signOut).toHaveBeenCalled()
  })

  it('when the sign-in account could not be removed it says so and still offers to sign out', async () => {
    deleteMyAccount.mockResolvedValue({ ok: true, data: { authDeleted: false } })
    await openAccount('Delete my account')
    fireEvent.input(await screen.findByLabelText('Type delete to confirm'), {
      target: { value: 'delete' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account and data' }))
    await flush()
    expect(screen.getByText('Your data is deleted')).toBeTruthy()
    expect(screen.getByText(/Ask the person who invited you/)).toBeTruthy()
    expect(screen.getByText(/the owner can finish it from the dashboard/)).toBeTruthy()
    expect(signOut).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    await flush()
    expect(signOut).toHaveBeenCalled()
  })

  it('a failed delete keeps the person signed in with the form and a retry message', async () => {
    deleteMyAccount.mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    await openAccount('Delete my account')
    fireEvent.input(await screen.findByLabelText('Type delete to confirm'), {
      target: { value: 'delete' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Delete my account and data' }))
    await flush()
    expect(screen.getByText(/Could not delete your account/)).toBeTruthy()
    expect(signOut).not.toHaveBeenCalled()
  })
})

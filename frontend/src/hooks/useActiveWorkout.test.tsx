import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest'
import type { AuthData } from '../auth'
import { SheetHost } from '../components/SheetHost'
import { preloadSheets } from '../components/sheetSlots'
import { Toast } from '../components/Toast'
import { resetEntries } from '../nav'
import { resetSheets } from '../sheets'
import { type FakeHistory, installFakeHistory, settle } from '../testing/fakeHistory'
import type { Schedule, SessionRow } from '../types'
import { updateGate, type WorkoutState } from '../updateGate'
import { readActiveWorkout } from '../utils/activeWorkout'
import { setsStore } from '../utils/setsStore'
import { useActiveWorkout } from './useActiveWorkout'

const hoisted = vi.hoisted(() => ({ openSheetFails: false, idMapFails: false }))
vi.mock('../utils/exerciseKeys', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../utils/exerciseKeys')>()
  return {
    ...actual,
    exerciseKeysNow: ((...args: Parameters<typeof actual.exerciseKeysNow>) =>
      hoisted.idMapFails && args[0].some((e) => !e.id)
        ? null
        : actual.exerciseKeysNow(...args)) as typeof actual.exerciseKeysNow,
    exerciseKeys: ((...args: Parameters<typeof actual.exerciseKeys>) =>
      hoisted.idMapFails && args[0].some((e) => !e.id)
        ? Promise.reject(new Error('offline'))
        : actual.exerciseKeys(...args)) as typeof actual.exerciseKeys,
  }
})
vi.mock('../sheets', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../sheets')>()
  return {
    ...actual,
    openSheet: ((...args: Parameters<typeof actual.openSheet>) => {
      if (hoisted.openSheetFails) throw new Error('sheet exploded')
      return actual.openSheet(...args)
    }) as typeof actual.openSheet,
  }
})

let clientCounter = 0
const logSession = vi.fn()
const rateSession = vi.fn()
vi.mock('../data', () => ({
  data: {
    logSession: (...args: unknown[]) => logSession(...args),
    rateSession: (...args: unknown[]) => rateSession(...args),
  },
  newClientId: () => `client-${++clientCounter}`,
}))

const KEY = 'workout_1'
const schedule: Schedule = {
  title: 'Workout 1',
  from_date: '2026-01-01',
  to_date: '2026-01-28',
  days: [
    { title: 'Day A', exercises: [{ name: 'Squat', prescription: '3 / 8', rest: '90s' }] },
    { title: 'Day B', exercises: [{ name: 'Press', prescription: '3 / 8', rest: '90s' }] },
  ],
}
const HOUR = 3600_000
const AUTH: AuthData = {
  access_token: 't',
  refresh_token: 'r',
  expires_at: 0,
  token_type: 'bearer',
  user: { id: 'u1', email: 'a@b.c' },
}

let fake: FakeHistory
const onEnd = vi.fn<() => void>()
const addSession = vi.fn<(row: SessionRow) => void>()
const fetchLog = vi.fn<() => Promise<void>>()

let staleRetry: (() => void) | undefined

const Harness = ({
  planVisible = true,
  storageKey = KEY,
  plan = schedule,
}: {
  planVisible?: boolean
  storageKey?: string
  plan?: Schedule
}) => {
  const w = useActiveWorkout({
    auth: AUTH,
    authState: 'authenticated',
    schedule: plan,
    storageKey,
    fetchLog,
    handleFailure: () => false,
    addSession,
    setEffort: () => {},
    planVisible,
    onEnd,
  })
  const first = staleRetry ?? w.toast?.action?.run
  if (w.toast?.action && !staleRetry) staleRetry = first
  return (
    <div>
      <p data-testid="state">{`${w.activeDay ?? 'none'}|${w.startedAt !== null}`}</p>
      <button type="button" onClick={() => w.handleStart(1)}>
        start
      </button>
      <button type="button" onClick={() => w.handleStart(0)}>
        start other
      </button>
      <button type="button" onClick={() => w.handleReset(w.activeDay ?? 0)}>
        reset
      </button>
      <button type="button" disabled={w.saving} onClick={() => w.handleDone('Day B', 600)}>
        done
      </button>
      {w.toast && <Toast toast={w.toast} onDismiss={w.dismissToast} />}
      <SheetHost />
    </div>
  )
}

const state = (): string => screen.getByTestId('state').textContent ?? ''
const flush = settle
const back = async (): Promise<void> => {
  fake.back()
  await flush()
}

// The effort rating is a chunk of its own (warmSets loads it on a phone): loaded once, so it draws when opened.
beforeAll(() => preloadSheets())

beforeEach(() => {
  localStorage.clear()
  fake = installFakeHistory()
  onEnd.mockReset()
  addSession.mockReset()
  fetchLog.mockReset()
  fetchLog.mockResolvedValue(undefined)
  staleRetry = undefined
  hoisted.openSheetFails = false
  hoisted.idMapFails = false
  logSession.mockReset()
  clientCounter = 0
  setsStore.reset()
  rateSession.mockReset()
  rateSession.mockResolvedValue({ ok: true, data: null })
})

afterEach(() => {
  cleanup()
  resetSheets()
  resetEntries()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const startWorkout = async (): Promise<void> => {
  render(<Harness />)
  fireEvent.click(screen.getByText('start'))
  await flush()
  localStorage.setItem(KEY, JSON.stringify({ 'day-1-ex-0': '2026-01-05T10:00:00.000Z' }))
}

describe('Back during a workout', () => {
  it('owns one pushed entry from Start', async () => {
    await startWorkout()
    expect(state()).toBe('1|true')
    expect(fake.length).toBe(2)
    expect(fake.state).toMatchObject({ workoutActive: true })
  })

  it('opens End workout? and clears nothing', async () => {
    await startWorkout()
    await back()
    expect(screen.getByText('End workout?')).toBeTruthy()
    expect(
      screen.getByText('Save logs what you have finished. Discard throws this workout away.'),
    ).toBeTruthy()
    expect(state()).toBe('1|true')
    expect(localStorage.getItem(KEY)).toContain('day-1-ex-0')
    expect(readActiveWorkout(KEY)?.day).toBe(1)
    expect(onEnd).not.toHaveBeenCalled()
  })

  it('Resume leaves everything as it was and keeps one workout entry', async () => {
    await startWorkout()
    await back()
    fireEvent.click(screen.getByText('Resume'))
    await flush()
    expect(state()).toBe('1|true')
    expect(localStorage.getItem(KEY)).toContain('day-1-ex-0')
    expect(fake.state).toMatchObject({ workoutActive: true })
    expect(fake.index).toBe(1)
    // Back again asks again.
    await back()
    expect(screen.getByText('End workout?')).toBeTruthy()
  })

  it('Discard clears the ticks, the timer and the active day, and leaves no entry', async () => {
    await startWorkout()
    await back()
    fireEvent.click(screen.getByText('Discard'))
    await flush()
    expect(state()).toBe('none|false')
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({})
    expect(readActiveWorkout(KEY)).toBeNull()
    expect(onEnd).toHaveBeenCalled()
    expect(fake.index).toBe(0)
  })

  it('Save what I did sends the existing finish flow and keeps the ticks if it fails', async () => {
    logSession.mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    await startWorkout()
    await back()
    fireEvent.click(screen.getByText('Save what I did'))
    // The finish flow is asynchronous after the click; on a slow CI runner it took more than one settle.
    await waitFor(() => expect(logSession).toHaveBeenCalledTimes(1))
    await flush()
    expect(logSession.mock.calls[0]?.[0]).toMatchObject({ workout: 'Workout 1', day: 'Day B' })
    expect(state()).toBe('1|true')
    expect(localStorage.getItem(KEY)).toContain('day-1-ex-0')
  })

  it('Save what I did clears the device only after the server has it', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 7 } })
    await startWorkout()
    await back()
    fireEvent.click(screen.getByText('Save what I did'))
    await waitFor(() => expect(state()).toBe('none|false'))
    await flush()
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({})
    // The workout's entry is gone; the effort sheet that opened owns the one left.
    expect(fake.index).toBe(1)
    expect(screen.getByText('How was that workout?')).toBeTruthy()
  })

  it('Done pops the workout entry and the effort sheet takes its place on the stack', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 7 } })
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    await flush()
    expect(state()).toBe('none|false')
    // The workout's entry went, the open sheet owns exactly one (a push made while the pop was
    // still on its way must not be the one that gets popped).
    expect(fake.index).toBe(1)
    expect(fake.state).toMatchObject({ modal: true })
    expect(screen.getByText('How was that workout?')).toBeTruthy()
    fireEvent.click(screen.getByText('Skip'))
    await flush()
    expect(fake.index).toBe(0)
  })

  it('a sheet opened during the workout pops only itself on Back', async () => {
    await startWorkout()
    await back() // End workout? is open
    await back() // Back again closes the sheet (Resume), not the workout
    await flush()
    expect(state()).toBe('1|true')
    expect(fake.state).toMatchObject({ workoutActive: true })
  })
})

describe('restoring a workout', () => {
  it('restores the day and timer with no exercise ticked, without pushing another entry', () => {
    const startedAt = Date.now() - 600_000
    localStorage.setItem(`${KEY}::active`, JSON.stringify({ day: 1, startedAt }))
    fake.pushState({ workoutActive: true }, '')
    resetEntries() // the page reloads on that entry
    render(<Harness />)
    expect(state()).toBe('1|true')
    expect(fake.length).toBe(2)
    expect(readActiveWorkout(KEY)?.startedAt).toBe(startedAt)
  })

  it('a timer older than 8 hours offers Resume or discard instead of clearing', async () => {
    localStorage.setItem(KEY, JSON.stringify({ 'day-1-ex-0': '2026-01-05T10:00:00.000Z' }))
    localStorage.setItem(
      `${KEY}::active`,
      JSON.stringify({ day: 1, startedAt: Date.now() - 9 * HOUR }),
    )
    render(<Harness />)
    await flush()
    expect(screen.getByText('Resume or discard this workout?')).toBeTruthy()
    // It names the day and when it started, and says what Resume does to the logged time.
    expect(screen.getByText(/Day B, started (today|yesterday|\w{3}) /)).toBeTruthy()
    expect(
      screen.getByText(/Resume restarts the timer from now, so the logged time will be short/),
    ).toBeTruthy()
    expect(localStorage.getItem(KEY)).toContain('day-1-ex-0')
    expect(state()).toBe('1|false')

    fireEvent.click(screen.getByText('Resume'))
    await flush()
    expect(state()).toBe('1|true')
    expect((readActiveWorkout(KEY)?.startedAt ?? 0) > Date.now() - 5000).toBe(true)
  })

  it('discarding a stale workout clears it', async () => {
    localStorage.setItem(KEY, JSON.stringify({ 'day-1-ex-0': '2026-01-05T10:00:00.000Z' }))
    localStorage.setItem(
      `${KEY}::active`,
      JSON.stringify({ day: 1, startedAt: Date.now() - 9 * HOUR }),
    )
    render(<Harness />)
    await flush()
    fireEvent.click(screen.getByText('Discard'))
    await flush()
    expect(state()).toBe('none|false')
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({})
    expect(readActiveWorkout(KEY)).toBeNull()
  })

  it('carries over a workout begun by the earlier build (ticks and the global timer)', () => {
    localStorage.setItem(KEY, JSON.stringify({ 'day-0-ex-0': '2026-01-05T10:00:00.000Z' }))
    localStorage.setItem('spotter_timer_started_at', String(Date.now() - 60_000))
    render(<Harness />)
    expect(state()).toBe('0|true')
    expect(localStorage.getItem('spotter_timer_started_at')).toBeNull()
  })
})

describe('Done saves optimistically', () => {
  const tick = (): string[] => Object.keys(JSON.parse(localStorage.getItem(KEY) ?? '{}'))

  it('appends the session and opens the effort sheet as soon as the insert resolves', async () => {
    let resolve: (v: unknown) => void = () => {}
    logSession.mockReturnValue(new Promise((r) => (resolve = r)))
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    expect(screen.queryByText('How was that workout?')).toBeNull()
    expect(addSession).not.toHaveBeenCalled()

    await act(async () => {
      resolve({ ok: true, data: { id: 42 } })
      await Promise.resolve()
      await Promise.resolve()
    })
    // Same tick as the insert result: no wait for the history refetch (it has not even answered).
    expect(addSession).toHaveBeenCalledTimes(1)
    const row = addSession.mock.calls[0]?.[0]
    expect(row).toMatchObject({
      id: 42,
      workout: 'Workout 1',
      day: 'Day B',
      duration_seconds: 600,
      effort: null,
    })
    expect(Number.isNaN(Date.parse(row?.logged_at ?? ''))).toBe(false)
    expect(screen.getByText('How was that workout?')).toBeTruthy()
    expect(screen.getByText(/10 min · 1\/1 exercise/)).toBeTruthy()
    expect(fetchLog).toHaveBeenCalledTimes(1)
  })

  it('disables Done while saving, and a second press creates no second session', async () => {
    let resolve: (v: unknown) => void = () => {}
    logSession.mockReturnValue(new Promise((r) => (resolve = r)))
    await startWorkout()
    const done = screen.getByText('done') as HTMLButtonElement
    fireEvent.click(done)
    await flush()
    expect(done.disabled).toBe(true)
    fireEvent.click(done)
    expect(logSession).toHaveBeenCalledTimes(1)
    await act(async () => {
      resolve({ ok: true, data: { id: 1 } })
      await Promise.resolve()
    })
    await flush()
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(done.disabled).toBe(false)
  })

  it('a rejected save keeps the ticks and the workout and offers Retry; Retry saves', async () => {
    logSession.mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(state()).toBe('1|true')
    expect(tick()).toContain('day-1-ex-0')
    expect(addSession).not.toHaveBeenCalled()
    expect(screen.queryByText('How was that workout?')).toBeNull()
    expect(screen.getByText(/No connection/)).toBeTruthy()

    logSession.mockResolvedValueOnce({ ok: true, data: { id: 9 } })
    fireEvent.click(screen.getByText('Retry'))
    await flush()
    await flush()
    expect(logSession).toHaveBeenCalledTimes(2)
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(state()).toBe('none|false')
    expect(tick()).toEqual([])
    expect(screen.getByText('How was that workout?')).toBeTruthy()
    expect(screen.queryByText(/No connection/)).toBeNull()
  })

  it('a thrown save also keeps the workout and offers Retry', async () => {
    logSession.mockRejectedValueOnce(new Error('boom'))
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(state()).toBe('1|true')
    expect(screen.getByText('Retry')).toBeTruthy()
  })

  it('a failing background refetch is silent', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 5 } })
    fetchLog.mockRejectedValue(new Error('network'))
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    await flush()
    expect(fetchLog).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByText(/Failed|Could not|No connection/)).toBeNull()
    expect(screen.getByText('How was that workout?')).toBeTruthy()
  })

  it('dismissing a toast never skips the effort prompt', async () => {
    vi.useFakeTimers()
    logSession.mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    fireEvent.click(screen.getByLabelText('Dismiss'))
    await flush()
    expect(screen.queryByText(/No connection/)).toBeNull()
    expect(screen.queryByText('How was that workout?')).toBeNull()

    logSession.mockResolvedValueOnce({ ok: true, data: { id: 3 } })
    fireEvent.click(screen.getByText('done'))
    await flush()
    await flush()
    // No toast owns the prompt: it is open with no toast on screen and stays open past the 5 s a
    // toast lasts, and nothing was rated by itself.
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.getByText('How was that workout?')).toBeTruthy()
    act(() => {
      vi.advanceTimersByTime(6000)
    })
    await flush()
    expect(screen.getByText('How was that workout?')).toBeTruthy()
    expect(rateSession).not.toHaveBeenCalled()
  })

  it('rating from the sheet sends the effort for the saved session and closes it', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 11 } })
    rateSession.mockResolvedValue({ ok: true, data: null })
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    await flush()
    fireEvent.click(screen.getByText('Hard'))
    await flush()
    expect(rateSession).toHaveBeenCalledWith(11, 4)
    expect(screen.queryByText('How was that workout?')).toBeNull()
  })
})

describe('a Retry toast belongs to its workout', () => {
  const failDone = async (): Promise<void> => {
    logSession.mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(screen.getByText('Retry')).toBeTruthy()
  }

  it('Discarding the workout removes the toast, and a stale Retry logs nothing', async () => {
    await failDone()
    fireEvent.click(screen.getByText('reset'))
    await flush()
    expect(screen.queryByText('Retry')).toBeNull()
    act(() => staleRetry?.())
    await flush()
    expect(logSession).toHaveBeenCalledTimes(1)
    expect(addSession).not.toHaveBeenCalled()
  })

  it('Starting another day removes the toast, and a stale Retry logs nothing', async () => {
    await failDone()
    fireEvent.click(screen.getByText('reset'))
    await flush()
    fireEvent.click(screen.getByText('start other'))
    await flush()
    expect(state()).toBe('0|true')
    act(() => staleRetry?.())
    await flush()
    expect(logSession).toHaveBeenCalledTimes(1)
    expect(state()).toBe('0|true')
  })

  it('Start removes a toast that is still showing', async () => {
    await failDone()
    fireEvent.click(screen.getByText('start other'))
    await flush()
    expect(screen.queryByText('Retry')).toBeNull()
  })
})

describe('a step after the save fails', () => {
  it('does not offer Retry and does not insert twice', async () => {
    // logger.error writes through console.warn (then reports, with no reporter here).
    const error = vi.spyOn(console, 'warn').mockImplementation(() => {})
    logSession.mockResolvedValue({ ok: true, data: { id: 7 } })
    await startWorkout()
    hoisted.openSheetFails = true
    fireEvent.click(screen.getByText('done'))
    await flush()
    await flush()
    expect(screen.queryByText('Retry')).toBeNull()
    expect(screen.queryByText(/Failed to save/)).toBeNull()
    expect(logSession).toHaveBeenCalledTimes(1)
    expect(addSession).toHaveBeenCalledTimes(1)
    expect(state()).toBe('none|false')
    expect(fetchLog).toHaveBeenCalledTimes(1)
    expect(error).toHaveBeenCalledWith(expect.stringMatching(/^\[after save: /), expect.anything())
    error.mockRestore()
  })
})

describe('Back when the workout screen is not the one showing', () => {
  it('falls through: no sheet, no trap, and the entry comes back with the screen', async () => {
    const { rerender } = render(<Harness />)
    fireEvent.click(screen.getByText('start'))
    await flush()
    expect(fake.index).toBe(1)

    rerender(<Harness planVisible={false} />)
    await flush()
    await back()
    expect(screen.queryByText('End workout?')).toBeNull()
    expect(fake.index).toBe(0)
    expect(state()).toBe('1|true')
    await back() // nothing left to pop: not trapped
    expect(screen.queryByText('End workout?')).toBeNull()

    // The plan returns: no unprompted sheet, and exactly one entry again.
    rerender(<Harness planVisible={true} />)
    await flush()
    expect(screen.queryByText('End workout?')).toBeNull()
    expect(fake.length).toBe(2)
    expect(fake.state).toMatchObject({ workoutActive: true })
    await back()
    expect(screen.getByText('End workout?')).toBeTruthy()
  })

  it('restores a stored workout only once the plan is showing', async () => {
    localStorage.setItem(`${KEY}::active`, JSON.stringify({ day: 1, startedAt: Date.now() - 1000 }))
    const { rerender } = render(<Harness planVisible={false} />)
    await flush()
    expect(state()).toBe('none|false')
    expect(fake.length).toBe(1)
    rerender(<Harness planVisible={true} />)
    await flush()
    expect(state()).toBe('1|true')
    expect(fake.length).toBe(2)
  })
})

describe('a new block under a running workout', () => {
  const next: Schedule = { ...schedule, title: 'Workout 2' }

  it('ends the workout of the old block and removes its records', async () => {
    logSession.mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    const { rerender } = render(<Harness />)
    fireEvent.click(screen.getByText('start'))
    await flush()
    localStorage.setItem(
      `${KEY}::rest`,
      JSON.stringify({ restEndsAt: Date.now() + 60_000, total: 60 }),
    )
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(screen.getByText('Retry')).toBeTruthy()

    rerender(<Harness storageKey="workout_2" plan={next} />)
    await flush()
    expect(state()).toBe('none|false')
    expect(localStorage.getItem(`${KEY}::active`)).toBeNull()
    expect(localStorage.getItem(`${KEY}::rest`)).toBeNull()
    expect(localStorage.getItem('workout_2::active')).toBeNull()
    expect(screen.queryByText('Retry')).toBeNull()
    expect(fake.index).toBe(0)
  })

  it('leaves a workout alone when the key did not change', async () => {
    const { rerender } = render(<Harness />)
    fireEvent.click(screen.getByText('start'))
    await flush()
    rerender(<Harness plan={{ ...schedule }} />)
    await flush()
    expect(state()).toBe('1|true')
  })
})

describe('set logging in the save', () => {
  const withSets: Schedule = {
    ...schedule,
    block_id: 7,
    days: [
      schedule.days[0] as Schedule['days'][number],
      {
        title: 'Day B',
        exercises: [
          { id: 'overhead-press', name: 'Press', prescription: '3 / 8', rest: '90s', sets: 3 },
          { id: 'lateral-raise', name: 'Raise', prescription: '3 / 12', rest: '60s', sets: 3 },
        ],
      },
    ],
  }
  const begin = async (): Promise<void> => {
    render(<Harness plan={withSets} />)
    fireEvent.click(screen.getByText('start'))
    await flush()
    // Press is completed with two confirmed sets and one unconfirmed; Raise is not completed.
    localStorage.setItem(KEY, JSON.stringify({ 'day-1-ex-0': '2026-01-05T10:00:00.000Z' }))
    setsStore.bind(KEY)
    setsStore.update('day-1-ex-0', () => [
      { weight: 40, reps: 8, done: true },
      { weight: 42.5, reps: 6, done: true },
      { weight: 45, reps: 5, done: false },
    ])
  }

  it('sends one client id, the start time, the block, the exercises done and the confirmed sets', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 7 } })
    await begin()
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(logSession).toHaveBeenCalledTimes(1)
    const payload = logSession.mock.calls[0]?.[0]
    expect(payload).toMatchObject({
      workout: 'Workout 1',
      day: 'Day B',
      duration_seconds: 600,
      client_id: 'client-1',
      block_id: 7,
      exercises_done: ['overhead-press'],
      sets: [
        { exercise_key: 'overhead-press', set_index: 1, weight_kg: 40, reps: 8 },
        { exercise_key: 'overhead-press', set_index: 2, weight_kg: 42.5, reps: 6 },
      ],
    })
    expect(Number.isNaN(Date.parse(payload.started_at))).toBe(false)
    expect(addSession.mock.calls[0]?.[0]).toMatchObject({
      client_id: 'client-1',
      block_id: 7,
      exercises_done: ['overhead-press'],
    })
  })

  it('a failed save keeps the sets draft, and Retry sends the same client id', async () => {
    logSession.mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    await begin()
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(localStorage.getItem(`${KEY}::sets`)).not.toBeNull()
    expect(readActiveWorkout(KEY)?.clientId).toBe('client-1')

    logSession.mockResolvedValueOnce({ ok: true, data: { id: 9 } })
    fireEvent.click(screen.getByText('Retry'))
    await flush()
    await flush()
    expect(logSession).toHaveBeenCalledTimes(2)
    expect(logSession.mock.calls[1]?.[0].client_id).toBe('client-1')
    expect(logSession.mock.calls[1]?.[0].sets).toHaveLength(2)
  })

  it('the draft and the id are removed only once the save has succeeded', async () => {
    let resolve: (v: unknown) => void = () => {}
    logSession.mockReturnValue(new Promise((r) => (resolve = r)))
    await begin()
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(localStorage.getItem(`${KEY}::sets`)).not.toBeNull()
    await act(async () => {
      resolve({ ok: true, data: { id: 3 } })
      await flush()
    })
    expect(localStorage.getItem(`${KEY}::sets`)).toBeNull()
    expect(localStorage.getItem(`${KEY}::active`)).toBeNull()
    expect(setsStore.get('day-1-ex-0')).toEqual([])
  })

  it('a reload keeps the client id: the restored workout saves under the same one', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 5 } })
    await begin()
    const id = readActiveWorkout(KEY)?.clientId
    expect(id).toBe('client-1')
    cleanup()
    setsStore.reset() // a new page load
    fake.pushState({ workoutActive: true }, '')
    resetEntries()
    render(<Harness plan={withSets} />)
    expect(state()).toBe('1|true')
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(logSession.mock.calls[0]?.[0].client_id).toBe('client-1')
    // The draft written before the reload is what is sent.
    expect(logSession.mock.calls[0]?.[0].sets).toHaveLength(2)
  })

  it('a workout stored before ids existed gets one on restore and keeps it', () => {
    localStorage.setItem(`${KEY}::active`, JSON.stringify({ day: 1, startedAt: Date.now() - 1000 }))
    fake.pushState({ workoutActive: true }, '')
    resetEntries()
    render(<Harness plan={withSets} />)
    expect(readActiveWorkout(KEY)?.clientId).toBe('client-1')
  })

  it('discarding the workout removes the draft', async () => {
    await begin()
    fireEvent.click(screen.getByText('reset'))
    await flush()
    expect(localStorage.getItem(`${KEY}::sets`)).toBeNull()
  })
})

describe('what Done sends and says', () => {
  const day = (exercises: Schedule['days'][number]['exercises']): Schedule => ({
    ...schedule,
    block_id: 7,
    days: [schedule.days[0] as Schedule['days'][number], { title: 'Day B', exercises }],
  })
  const ex = (id: string | undefined, name: string) => ({
    ...(id ? { id } : {}),
    name,
    prescription: '3 / 8',
    rest: '90s',
    sets: 3,
  })
  const confirmed = (n: number, weight = 40) =>
    Array.from({ length: n }, () => ({ weight, reps: 8, done: true }))
  const start = async (plan: Schedule): Promise<void> => {
    render(<Harness plan={plan} />)
    fireEvent.click(screen.getByText('start'))
    await flush()
    setsStore.bind(KEY)
  }

  it('an exercise with a confirmed set is done even when it is not ticked', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 1, created: true } })
    await start(day([ex('press', 'Press'), ex('raise', 'Raise'), ex('curl', 'Curl')]))
    localStorage.setItem(KEY, JSON.stringify({ 'day-1-ex-0': '2026-01-05T10:00:00.000Z' }))
    setsStore.update('day-1-ex-1', () => confirmed(1))
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(logSession.mock.calls[0]?.[0].exercises_done).toEqual(['press', 'raise'])
  })

  it('exercises that share a key are merged and numbered 1..n', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 1, created: true } })
    await start(day([ex('curl', 'Curl'), ex('curl', 'Curl (cable)')]))
    setsStore.update('day-1-ex-0', () => confirmed(2, 10))
    setsStore.update('day-1-ex-1', () => confirmed(1, 12))
    fireEvent.click(screen.getByText('done'))
    await flush()
    const payload = logSession.mock.calls[0]?.[0]
    expect(
      payload.sets.map((x: { set_index: number; weight_kg: number }) => [x.set_index, x.weight_kg]),
    ).toEqual([
      [1, 10],
      [2, 10],
      [3, 12],
    ])
    expect(payload.exercises_done).toEqual(['curl'])
  })

  it('a retry answered with created false keeps the earlier save and says so', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 4, created: false } })
    await start(day([ex('press', 'Press')]))
    setsStore.update('day-1-ex-0', () => confirmed(1))
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(screen.getByText('Your earlier save was kept')).toBeTruthy()
    expect(localStorage.getItem(`${KEY}::sets`)).toBeNull()
  })

  it('sets that cannot be saved as they are offer to save the workout without them', async () => {
    logSession.mockResolvedValueOnce({ ok: false, error: { kind: 'sets_conflict' } })
    await start(day([ex('press', 'Press')]))
    setsStore.update('day-1-ex-0', () => confirmed(2))
    fireEvent.click(screen.getByText('done'))
    await flush()
    expect(
      screen.getByText('This workout could not be saved as is. Save without sets?'),
    ).toBeTruthy()
    expect(localStorage.getItem(`${KEY}::sets`)).not.toBeNull()
    logSession.mockResolvedValueOnce({ ok: true, data: { id: 8, created: true } })
    fireEvent.click(screen.getByText('Save without sets'))
    await flush()
    await flush()
    const second = logSession.mock.calls[1]?.[0]
    expect(second.sets).toEqual([])
    expect(second.exercises_done).toEqual(['press'])
    expect(second.client_id).toBe('client-1')
  })

  it('without the id map, exercises without an id get no sets and no done entry, and the toast says so', async () => {
    hoisted.idMapFails = true
    logSession.mockResolvedValue({ ok: true, data: { id: 2, created: true } })
    await start(day([ex(undefined, 'Old Press'), ex('raise', 'Raise')]))
    setsStore.update('day-1-ex-0', () => confirmed(2))
    setsStore.update('day-1-ex-1', () => confirmed(1))
    fireEvent.click(screen.getByText('done'))
    await flush()
    const payload = logSession.mock.calls[0]?.[0]
    expect(payload.sets.map((x: { exercise_key: string }) => x.exercise_key)).toEqual(['raise'])
    expect(payload.exercises_done).toEqual(['raise'])
    expect(screen.getByText(/Some sets could not be saved without a connection/)).toBeTruthy()
  })

  it('a mixed workout (weight and reps, bodyweight reps, a hold) sends each kind in its own shape', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 6, created: true } })
    await start(day([ex('press', 'Press'), ex('push-up', 'Push-up'), ex('plank', 'Plank')]))
    setsStore.update('day-1-ex-0', () => [{ weight: 40, reps: 8, done: true }])
    setsStore.update('day-1-ex-1', () => [
      { weight: 0, reps: 12, done: true },
      { weight: 0, reps: 10, done: true },
    ])
    setsStore.update('day-1-ex-2', () => [{ weight: 0, reps: 0, seconds: 45, done: true }])
    fireEvent.click(screen.getByText('done'))
    await flush()
    const payload = logSession.mock.calls[0]?.[0]
    expect(payload.sets).toEqual([
      { exercise_key: 'press', set_index: 1, weight_kg: 40, reps: 8 },
      { exercise_key: 'push-up', set_index: 1, weight_kg: 0, reps: 12 },
      { exercise_key: 'push-up', set_index: 2, weight_kg: 0, reps: 10 },
      { exercise_key: 'plank', set_index: 1, weight_kg: 0, reps: null, seconds: 45 },
    ])
    expect(payload.exercises_done).toEqual(['press', 'push-up', 'plank'])
  })
})

describe('what the update gate is told (no new version takes over mid-workout)', () => {
  // What the gate heard, a repeat of the same state counted once.
  const reported = (): WorkoutState[] =>
    setWorkout.mock.calls.map(([s]) => s).filter((s, i, all) => i === 0 || all[i - 1] !== s)
  let setWorkout: MockInstance<(state: WorkoutState) => void>
  beforeEach(() => {
    setWorkout = vi.spyOn(updateGate, 'setWorkout').mockImplementation(() => {})
  })
  afterEach(() => setWorkout.mockRestore())

  it.each<{
    name: string
    stored: boolean
    planVisible: boolean
    act: string[]
    expected: WorkoutState[]
  }>([
    { name: 'nothing stored: idle', stored: false, planVisible: true, act: [], expected: ['idle'] },
    {
      name: 'a stored workout: active',
      stored: true,
      planVisible: true,
      act: [],
      expected: ['active'],
    },
    {
      name: 'not looked for yet: nothing',
      stored: true,
      planVisible: false,
      act: [],
      expected: [],
    },
    {
      name: 'Start, then discard',
      stored: false,
      planVisible: true,
      act: ['start', 'reset'],
      expected: ['idle', 'active', 'idle'],
    },
    // Off the plan App.tsx reports (App.test.tsx); from 'leave plan' on, only what the hook says once
    // the plan is back is counted.
    {
      // Signed out, then in again with the workout still on screen.
      name: 'Start, sign out, sign in again: active again',
      stored: false,
      planVisible: true,
      act: ['start', 'leave plan', 'back to plan'],
      expected: ['active'],
    },
    {
      name: 'idle, a form, back to the plan: idle again',
      stored: false,
      planVisible: true,
      act: ['leave plan', 'back to plan'],
      expected: ['idle'],
    },
    {
      name: 'off the plan the hook says nothing',
      stored: false,
      planVisible: true,
      act: ['start', 'leave plan'],
      expected: [],
    },
  ])('$name', async ({ stored, planVisible, act, expected }) => {
    if (stored) {
      localStorage.setItem(`${KEY}::active`, JSON.stringify({ day: 1, startedAt: Date.now() }))
    }
    const { rerender } = render(<Harness planVisible={planVisible} />)
    for (const step of act) {
      if (step === 'leave plan') setWorkout.mockClear()
      if (step === 'leave plan' || step === 'back to plan') {
        rerender(<Harness planVisible={step === 'back to plan'} />)
      } else fireEvent.click(screen.getByText(step))
      await flush()
    }
    expect(reported()).toEqual(expected)
  })

  it('a saved workout reports idle once the server has it', async () => {
    logSession.mockResolvedValue({ ok: true, data: { id: 7 } })
    await startWorkout()
    fireEvent.click(screen.getByText('done'))
    await waitFor(() => expect(reported().at(-1)).toBe('idle'))
  })
})

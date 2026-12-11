import { act, cleanup, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AuthData } from '../auth'
import type { Schedule, SessionRow } from '../types'
import { writeActiveWorkout } from '../utils/activeWorkout'
import { type AppData, useAppData } from './useAppData'

vi.mock('../auth', () => ({ signOut: vi.fn(async () => {}) }))

const loadSessions = vi.fn()
const loadSchedule = vi.fn((): Promise<unknown> => new Promise(() => {}))
vi.mock('../data', () => ({
  data: {
    loadSessions: () => loadSessions(),
    loadEnrollment: () => new Promise(() => {}),
    loadSchedule: () => loadSchedule(),
    loadProfile: () => new Promise(() => {}),
    readCachedSchedule: () => null,
  },
}))

const AUTH: AuthData = {
  access_token: 't',
  refresh_token: 'r',
  expires_at: 0,
  token_type: 'bearer',
  user: { id: 'u1', email: 'a@b.c' },
}

const row = (id: number, effort: number | null = null): SessionRow => ({
  id,
  workout: 'Workout 1',
  day: 'Day A',
  duration_seconds: 600,
  logged_at: '2026-01-05T10:00:00.000Z',
  effort,
  user_id: 'u1',
  exercise_end_at: null,
})

let api: AppData
const noop = (): void => {}
const Harness = () => {
  api = useAppData(AUTH, 'authenticated', false, noop)
  return (
    <div>
      <p data-testid="sessions">{JSON.stringify(api.sessions.map((s) => [s.id, s.effort]))}</p>
      <p data-testid="error">{String(api.sessionsFetchError)}</p>
      <p data-testid="ready">{String(api.sessionsReady)}</p>
    </div>
  )
}

const sessions = (): string => screen.getByTestId('sessions').textContent ?? ''

interface Deferred {
  promise: Promise<unknown>
  resolve: (value: unknown) => void
}
const deferred = (): Deferred => {
  let resolve: (value: unknown) => void = () => {}
  const promise = new Promise((r) => {
    resolve = r
  })
  return { promise, resolve }
}
const ok = (rows: SessionRow[]) => ({ ok: true, data: { sessions: rows, log: {} } })
const settle = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
  })
}

beforeEach(() => {
  localStorage.clear()
  loadSessions.mockReset()
  loadSchedule.mockReset()
  loadSchedule.mockImplementation(() => new Promise(() => {}))
})
afterEach(cleanup)

describe('the plan and its swaps', () => {
  const plan = (exerciseId: string, swappedFrom?: { id: string; name: string }): Schedule => ({
    title: 'Workout 30',
    from_date: '2026-11-01',
    to_date: '2026-11-28',
    block_id: 9,
    days: [
      {
        title: 'Push',
        exercises: [
          {
            id: exerciseId,
            name: exerciseId,
            prescription: '3 / 8',
            rest: '90s',
            ...(swappedFrom ? { swappedFrom } : {}),
          },
        ],
      },
    ],
  })

  it('a reload after a swap shows the swapped exercise; the title, and so the storage key, stay the same', async () => {
    loadSessions.mockResolvedValue(ok([]))
    loadSchedule.mockResolvedValueOnce({
      ok: true,
      data: { schedule: plan('bench'), fromCache: false },
    })
    render(<Harness />)
    await settle()
    expect(api.schedule?.days[0]?.exercises[0]?.id).toBe('bench')
    const key = api.storageKey
    loadSchedule.mockResolvedValueOnce({
      ok: true,
      data: { schedule: plan('dip', { id: 'bench', name: 'bench' }), fromCache: false },
    })
    act(() => api.reloadPlan())
    await settle()
    expect(api.schedule?.days[0]?.exercises[0]?.id).toBe('dip')
    expect(api.storageKey).toBe(key)
    expect(api.swapsFailed).toBe(0)
  })

  it("in the deload week the plan shows that week's sets; the title, and so the storage key, stay the same", async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 10, 25, 12))
    const deload = { week: 4, kind: 'deload' as const, sets_multiplier: 0.6, load_multiplier: 0.9 }
    loadSessions.mockResolvedValue(ok([]))
    loadSchedule.mockResolvedValue({
      ok: true,
      data: { schedule: { ...plan('bench'), week_plan: [deload] }, fromCache: false },
    })
    render(<Harness />)
    await settle()
    vi.useRealTimers()
    expect(api.schedule?.days[0]?.exercises[0]?.prescription).toBe('2 / 8')
    expect(api.storageKey).toBe('workout_30')
  })

  it("a running workout keeps the sets of the week it started in, past midnight and past the block's end", async () => {
    // Week 4 (Nov 22 to 28) is the deload of a block running Nov 1 to 28.
    const weekPlan = [1, 2, 3, 4].map((week) => ({
      week,
      kind: week === 4 ? ('deload' as const) : ('build' as const),
      sets_multiplier: week === 4 ? 0.6 : 1,
      load_multiplier: week === 4 ? 0.9 : 1,
    }))
    const cases = [
      {
        name: 'started in week 3, now in the deload week',
        start: new Date(2026, 10, 21, 23, 30),
        now: new Date(2026, 10, 22, 0, 30),
        want: '3 / 8',
      },
      {
        name: 'started on the last day, now after to_date',
        start: new Date(2026, 10, 28, 23, 30),
        now: new Date(2026, 10, 29, 0, 30),
        want: '2 / 8',
      },
    ]
    loadSessions.mockResolvedValue(ok([]))
    loadSchedule.mockResolvedValue({
      ok: true,
      data: { schedule: { ...plan('bench'), week_plan: weekPlan }, fromCache: false },
    })
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      for (const c of cases) {
        localStorage.clear()
        writeActiveWorkout('workout_30', { day: 0, startedAt: c.start.getTime() })
        vi.setSystemTime(c.now)
        render(<Harness />)
        await settle()
        expect(api.schedule?.days[0]?.exercises[0]?.prescription, c.name).toBe(c.want)
        cleanup()
      }
    } finally {
      vi.useRealTimers()
    }
  })

  describe("this week's sets from how last week went", () => {
    // Week 1 of the block is Nov 1 to 7; today, Nov 12, is in week 2.
    const lastWeek = (id: number, date: string, effort: number): SessionRow => ({
      ...row(id, effort),
      workout: 'Workout 30',
      day: 'Push',
      logged_at: `${date}T12:00:00.000Z`,
      exercises_done: ['bench'],
    })
    const hardWeek = [lastWeek(1, '2026-11-03', 5), lastWeek(2, '2026-11-05', 5)]
    const sets = (): string | undefined => api.schedule?.days[0]?.exercises[0]?.prescription
    const startedToday = new Date(2026, 10, 12, 11).getTime()

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date(2026, 10, 12, 12))
      loadSchedule.mockResolvedValue({
        ok: true,
        data: { schedule: plan('bench'), fromCache: false },
      })
    })
    afterEach(() => vi.useRealTimers())

    it('a hard last week takes one set off, only once the history is read; the storage key stays', async () => {
      const history = deferred()
      loadSessions.mockReturnValue(history.promise)
      render(<Harness />)
      await settle()
      expect(sets(), 'planned sets while the history loads').toBe('3 / 8')
      expect(api.weekAdjustment).toBe('none')
      history.resolve(ok(hardWeek))
      await settle()
      expect(sets()).toBe('2 / 8')
      expect(api.weekAdjustment).toBe('fewer')
      expect(api.storageKey).toBe('workout_30')
    })

    it('a running workout keeps the adjustment it started with when the reloaded history is empty', async () => {
      writeActiveWorkout('workout_30', { day: 0, startedAt: startedToday, adjustment: 'fewer' })
      loadSessions.mockResolvedValue(ok([]))
      render(<Harness />)
      await settle()
      expect(sets()).toBe('2 / 8')
      expect(api.weekAdjustment).toBe('fewer')
    })

    it('rating a workout of last week does not change the sets of a running workout', async () => {
      writeActiveWorkout('workout_30', { day: 0, startedAt: startedToday, adjustment: 'none' })
      loadSessions.mockResolvedValue(
        ok([lastWeek(1, '2026-11-03', 3), lastWeek(2, '2026-11-05', 3)]),
      )
      render(<Harness />)
      await settle()
      act(() => {
        api.setEffort(1, 5)
        api.setEffort(2, 5)
      })
      expect(sets()).toBe('3 / 8')
      expect(api.weekAdjustment).toBe('none')
    })

    it('a running workout stored before the adjustment existed reads as no adjustment', async () => {
      writeActiveWorkout('workout_30', { day: 0, startedAt: startedToday })
      loadSessions.mockResolvedValue(ok(hardWeek))
      render(<Harness />)
      await settle()
      expect(sets()).toBe('3 / 8')
      expect(api.weekAdjustment).toBe('none')
    })
  })

  it('counts each load whose swaps could not be read, so the app can say so', async () => {
    loadSessions.mockResolvedValue(ok([]))
    loadSchedule.mockResolvedValue({
      ok: true,
      data: { schedule: plan('bench'), fromCache: false, swapsFailed: true },
    })
    render(<Harness />)
    await settle()
    expect(api.swapsFailed).toBe(1)
    act(() => api.reloadPlan())
    await settle()
    expect(api.swapsFailed).toBe(2)
  })
})

describe('the history list', () => {
  it('a slow first load that answers after Done keeps the new workout', async () => {
    const first = deferred()
    const second = deferred()
    loadSessions.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    render(<Harness />)
    await settle()
    act(() => api.addSession(row(1)))
    act(() => void api.fetchLog())
    await settle()
    // The refetch answers from before the insert was visible, then the old load answers.
    second.resolve(ok([]))
    await settle()
    expect(sessions()).toBe('[[1,null]]')
    first.resolve(ok([]))
    await settle()
    expect(sessions()).toBe('[[1,null]]')
    expect(screen.getByTestId('ready').textContent).toBe('true')
  })

  it('a late refetch after a rating keeps the rating', async () => {
    loadSessions.mockResolvedValueOnce(ok([]))
    render(<Harness />)
    await settle()
    act(() => api.addSession(row(1)))
    const refetch = deferred()
    loadSessions.mockReturnValueOnce(refetch.promise)
    act(() => void api.fetchLog())
    act(() => api.setEffort(1, 4))
    expect(sessions()).toBe('[[1,4]]')
    refetch.resolve(ok([row(1, null)]))
    await settle()
    expect(sessions()).toBe('[[1,4]]')
  })

  it('takes the server rows and its newer effort over what it had', async () => {
    loadSessions.mockResolvedValueOnce(ok([row(1)]))
    render(<Harness />)
    await settle()
    loadSessions.mockResolvedValueOnce(ok([row(1, 2), row(2)]))
    act(() => void api.fetchLog())
    await settle()
    expect(sessions()).toBe('[[1,2],[2,null]]')
  })

  it('an older request that fails after a newer one answered changes nothing', async () => {
    const older = deferred()
    loadSessions.mockReturnValueOnce(older.promise).mockResolvedValueOnce(ok([row(1)]))
    render(<Harness />)
    await settle()
    act(() => void api.fetchLog())
    await settle()
    expect(sessions()).toBe('[[1,null]]')
    older.resolve({ ok: false, error: { kind: 'offline' } })
    await settle()
    expect(screen.getByTestId('error').textContent).toBe('false')
    expect(sessions()).toBe('[[1,null]]')
  })
})

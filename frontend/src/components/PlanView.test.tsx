import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Schedule } from '../types'
import { localToday } from '../utils/dates'
import { PlanView } from './PlanView'

const schedule: Schedule = {
  title: 'Workout 8',
  from_date: '2026-06-01',
  to_date: '2026-06-28',
  days: [{ title: 'Upper A', exercises: [{ name: 'Press', prescription: '3 / 8', rest: '90s' }] }],
}

type Props = Parameters<typeof PlanView>[0]
const d = {
  enrollmentState: null,
  sessions: [],
  sessionsReady: true,
  planConfirmed: true,
  storageKey: 'workout_8',
  // Read at render, like `useAppData` with no workout running: today.
  get weekDay(): string {
    return localToday()
  },
  log: {},
  logLastDone: {},
} as unknown as Props['d']
const rest = { remaining: null } as unknown as Props['rest']
const workout = (startedAt: number | null): Props['w'] =>
  ({
    startedAt,
    activeDay: startedAt === null ? null : 0,
    saving: false,
    toast: null,
    handleStart: () => {},
    handleReset: () => {},
    handleDone: () => {},
  }) as unknown as Props['w']
interface ViewOptions {
  readOnly?: boolean
  /** The local day of the last server answer (`scheduleServerDay`). */
  serverDay?: string | null
  route?: Props['route']
}
const view = (startedAt: number | null, o: ViewOptions = {}) => (
  <PlanView
    schedule={schedule}
    readOnly={o.readOnly ?? false}
    auth={null}
    d={o.serverDay === undefined ? d : { ...d, scheduleServerDay: o.serverDay }}
    w={workout(startedAt)}
    rest={rest}
    route={o.route ?? 'today'}
    setRoute={() => {}}
    onPreferences={() => {}}
    onLogout={() => {}}
  />
)

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

// The block ends on 28 June. The card loads as a lazy chunk: wait for it before saying it is absent.
const LATE = 'Your next block is late'
const on = (m: number, d: number): void => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, m - 1, d, 12))
}
const settle = async (): Promise<void> => {
  await vi.dynamicImportSettled()
  await new Promise((r) => setTimeout(r, 0))
}

describe('PlanView when the next block is late', () => {
  it('shows the card on Today for an overdue block the server sent today', async () => {
    on(7, 1)
    render(view(null, { serverDay: '2026-07-01' }))
    expect(await screen.findByRole('heading', { name: LATE })).toBeTruthy()
  })

  it.each([
    ['the schedule is the device copy served offline', null, { serverDay: null }, [7, 1]],
    [
      'the server answer is from an earlier day (an app resumed later)',
      null,
      { serverDay: '2026-06-30' },
      [7, 1],
    ],
    ['a workout is running', Date.now(), { serverDay: '2026-07-01' }, [7, 1]],
    [
      'the view is the read-only copy before sign-in',
      null,
      { serverDay: '2026-07-01', readOnly: true },
      [7, 1],
    ],
    [
      'the block ended yesterday (the daily run may not have come yet)',
      null,
      { serverDay: '2026-06-29' },
      [6, 29],
    ],
  ] as const)('shows no card when %s', async (_, startedAt, o, [m, day]) => {
    on(m, day)
    render(view(startedAt, o))
    await settle()
    expect(screen.queryByRole('heading', { name: LATE })).toBeNull()
  })

  it('on Plan, points to Today instead of showing a second card', async () => {
    on(7, 1)
    render(view(null, { serverDay: '2026-07-01', route: 'plan' }))
    await settle()
    expect(screen.getByText('The next one is late: see Today')).toBeTruthy()
    expect(screen.queryByRole('heading', { name: LATE })).toBeNull()
  })
})

describe('PlanView when a workout starts', () => {
  it('keeps the very same tab bar node and the tab bar padding on the content', () => {
    const { container, rerender } = render(view(null))
    const nav = container.querySelector('nav[aria-label="Main"]')
    expect(nav).not.toBeNull()
    expect(container.querySelectorAll('nav')).toHaveLength(1)
    expect(container.querySelector('.tab-pad')).not.toBeNull()
    expect(container.querySelector('.workout-active-pad')).toBeNull()

    rerender(view(Date.now()))
    expect(container.querySelectorAll('nav')).toHaveLength(1)
    expect(container.querySelector('nav[aria-label="Main"]')).toBe(nav)
    expect(container.querySelector('.tab-pad')).not.toBeNull()
    expect(container.querySelector('.workout-active-pad')).not.toBeNull()
  })

  it('names no element but the pinned bars: a tab change cannot create a card layer', () => {
    const { container } = render(view(Date.now()))
    const named = [...container.querySelectorAll<HTMLElement>('[style]')].filter(
      (el) => el.style.viewTransitionName,
    )
    expect(named.map((el) => el.style.viewTransitionName)).toEqual(['timer-bar'])
  })
})

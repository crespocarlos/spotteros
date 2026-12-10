import { cleanup, render } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Schedule } from '../types'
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
const view = (startedAt: number | null) => (
  <PlanView
    schedule={schedule}
    readOnly={false}
    auth={null}
    d={d}
    w={workout(startedAt)}
    rest={rest}
    route="today"
    setRoute={() => {}}
    onPreferences={() => {}}
    onLogout={() => {}}
  />
)

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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

  it('puts the tab bar last in the app shell and pads the content above it', () => {
    const { container } = render(view(null))
    const shell = container.querySelector('.app-shell') as HTMLElement
    expect(shell.lastElementChild?.matches('nav.tab-bar')).toBe(true)
    expect(container.querySelector('.tab-pad')).not.toBeNull()
  })

  it('names no element but the pinned bars: a tab change cannot create a card layer', () => {
    const { container } = render(view(Date.now()))
    const named = [...container.querySelectorAll<HTMLElement>('[style]')].filter(
      (el) => el.style.viewTransitionName,
    )
    expect(named.map((el) => el.style.viewTransitionName)).toEqual(['timer-bar'])
  })
})

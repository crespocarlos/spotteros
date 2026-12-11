import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Schedule } from '../types'
import { localToday } from '../utils/dates'
import { TodayTab } from './TodayTab'
import { WhatChangedCard } from './WhatChangedCard'

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const DAY = 86_400_000
const date = (offset: number): string =>
  new Date(Date.now() + offset * DAY).toISOString().slice(0, 10)

const schedule = (over: Partial<Schedule> = {}): Schedule => ({
  title: 'Workout 9',
  from_date: date(-2),
  to_date: date(25),
  days: [{ title: 'Upper', exercises: [] }],
  adaptations: [
    {
      code: 'early_deload',
      text: 'Your last two workouts felt very hard, so this block starts with a lighter week.',
    },
    {
      code: 'extra_sets',
      text: 'Your workouts felt easy, so accessory exercises have 2 more sets.',
    },
  ],
  ...over,
})

describe('the what-changed card', () => {
  it('reads the stored reasons at the start of a block, in the glossary words', () => {
    render(<WhatChangedCard schedule={schedule()} readOnly={false} />)
    expect(screen.getByRole('heading', { name: 'What changed and why' })).toBeTruthy()
    expect(screen.getByText(/Your last two workouts felt very hard/)).toBeTruthy()
    expect(screen.getByText(/accessory exercises have 2 more sets/)).toBeTruthy()
    expect(screen.getByText(/How Block 9 differs from your last block/)).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/\b(session|tick)\b/i)
  })

  it('is dismissible, and stays dismissed for that block only', () => {
    const { unmount } = render(<WhatChangedCard schedule={schedule()} readOnly={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Got it' }))
    expect(screen.queryByText('What changed and why')).toBeNull()
    unmount()
    render(<WhatChangedCard schedule={schedule()} readOnly={false} />)
    expect(screen.queryByText('What changed and why')).toBeNull()
    cleanup()
    render(<WhatChangedCard schedule={schedule({ title: 'Workout 10' })} readOnly={false} />)
    expect(screen.getByText('What changed and why')).toBeTruthy()
  })

  it('shows nothing without reasons, for an old block, or before the plan is confirmed', () => {
    const { rerender } = render(
      <WhatChangedCard schedule={schedule({ adaptations: [] })} readOnly={false} />,
    )
    expect(screen.queryByText('What changed and why')).toBeNull()
    rerender(
      <WhatChangedCard
        schedule={schedule({ from_date: date(-20), to_date: date(7) })}
        readOnly={false}
      />,
    )
    expect(screen.queryByText('What changed and why')).toBeNull()
    rerender(<WhatChangedCard schedule={schedule()} readOnly />)
    expect(screen.queryByText('What changed and why')).toBeNull()
    expect(localStorage.getItem('spotter_changes_seen')).toBeNull()
  })

  it('appears on Today', () => {
    render(
      <TodayTab
        schedule={schedule()}
        sessions={[]}
        sessionsReady
        sessionsFailed={false}
        log={{}}
        logLastDone={{}}
        storageKey="k"
        weekDay={localToday()}
        planConfirmed
        activeDay={null}
        saving={false}
        onStart={() => {}}
        onReset={() => {}}
        onDone={() => {}}
        onRestStart={() => {}}
        onRestCancel={() => {}}
        onSeePlan={() => {}}
        readOnly={false}
      />,
    )
    expect(screen.getByText('What changed and why')).toBeTruthy()
  })
})

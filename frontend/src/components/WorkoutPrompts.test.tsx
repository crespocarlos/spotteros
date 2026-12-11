import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { EffortPrompt } from './EffortPrompt'
import { describeStart } from './WorkoutPrompts'

afterEach(cleanup)

describe('describeStart', () => {
  const now = new Date(2026, 10, 25, 9, 0).getTime()
  it('says today, yesterday, or the date, with the time', () => {
    expect(describeStart(new Date(2026, 10, 25, 7, 5).getTime(), now)).toBe('today 07:05')
    expect(describeStart(new Date(2026, 10, 24, 18, 30).getTime(), now)).toBe('yesterday 18:30')
    expect(describeStart(new Date(2026, 10, 20, 18, 30).getTime(), now)).toMatch(/18:30$/)
  })
})

describe('the summary line', () => {
  const summary = (done: number, total: number) => (
    <EffortPrompt
      sessionId={1}
      summary={{ minutes: 10, done, total }}
      onRate={() => {}}
      onClose={() => {}}
    />
  )
  it('pluralises exercises', () => {
    const { rerender } = render(summary(1, 1))
    expect(screen.getByText('Workout logged · 10 min · 1/1 exercise')).toBeTruthy()
    rerender(summary(2, 3))
    expect(screen.getByText('Workout logged · 10 min · 2/3 exercises')).toBeTruthy()
    rerender(summary(0, 0))
    expect(screen.getByText('Workout logged · 10 min · 0/0 exercises')).toBeTruthy()
  })
  it('uses one word for the thing that was logged', () => {
    render(summary(1, 2))
    expect(screen.getByText('How was that workout?')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/session|ticks/i)
  })
  it('names the personal records in one line, and has none without them', () => {
    const { rerender } = render(summary(2, 2))
    expect(document.querySelector('[data-records]')).toBeNull()
    rerender(
      <EffortPrompt
        sessionId={1}
        summary={{ minutes: 10, done: 2, total: 2, records: ['Bench', 'Squat'] }}
        onRate={() => {}}
        onClose={() => {}}
      />,
    )
    expect(document.querySelector('[data-records]')?.textContent).toBe(
      '★ New personal record: Bench, Squat',
    )
  })
})

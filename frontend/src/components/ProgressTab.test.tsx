import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Schedule } from '../types'
import { ProgressTab } from './ProgressTab'

const extra = { experience: null, goal: null, onRate: () => {}, onFailure: () => false }

afterEach(cleanup)

const schedule: Schedule = {
  title: 'Workout 1',
  from_date: '2026-06-01',
  to_date: '2026-06-28',
  days: [{ title: 'Upper A', exercises: [] }],
}

describe('Progress', () => {
  it('shows a skeleton, not "0 workouts", while the history loads', () => {
    render(
      <ProgressTab
        sessions={[]}
        schedule={schedule}
        ready={false}
        failed={false}
        onRetry={() => {}}
        {...extra}
      />,
    )
    expect(screen.getByTestId('progress-skeleton')).toBeTruthy()
    expect(screen.queryByRole('tab', { name: 'History' })).toBeNull()
  })

  it("says it couldn't load the history, with a Retry that retries", () => {
    const onRetry = vi.fn()
    render(
      <ProgressTab
        sessions={[]}
        schedule={schedule}
        ready={false}
        failed
        onRetry={onRetry}
        {...extra}
      />,
    )
    expect(screen.getByText("Couldn't load your history.")).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('progress-skeleton')).toBeNull()
  })

  it('draws the tabs once the history is known, without negative margins that would overflow', async () => {
    const { container } = render(
      <ProgressTab
        sessions={[]}
        schedule={schedule}
        ready
        failed={false}
        onRetry={() => {}}
        {...extra}
      />,
    )
    expect(await screen.findByRole('tab', { name: 'History' })).toBeTruthy()
    expect(container.innerHTML).not.toMatch(/class="[^"]*\s-m[xlrt]-/)
    expect(container.innerHTML).not.toMatch(/class="-m[xlrt]-/)
    // Nothing inside is given a width of its own beyond the column.
    for (const el of container.querySelectorAll('*')) {
      expect(el.className?.toString() ?? '').not.toMatch(/(^|\s)(w-screen|min-w-\[|w-\[\d)/)
    }
  })

  it('keeps showing the stats when only a refresh failed', async () => {
    render(
      <ProgressTab sessions={[]} schedule={schedule} ready failed onRetry={() => {}} {...extra} />,
    )
    expect(await screen.findByRole('tab', { name: 'History' })).toBeTruthy()
  })
})

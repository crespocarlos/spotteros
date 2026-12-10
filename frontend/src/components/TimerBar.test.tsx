import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TimerBar } from './TimerBar'

const START = new Date('2026-01-05T10:00:00Z').getTime()

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(START + 75_000)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('TimerBar', () => {
  it('shows the elapsed time since the workout started as m:ss', () => {
    render(<TimerBar startedAt={START} />)
    expect(screen.getByRole('button').textContent).toBe('⏱ 1:15')
  })

  it('advances every second', () => {
    render(<TimerBar startedAt={START} />)
    act(() => {
      vi.advanceTimersByTime(5000)
    })
    expect(screen.getByRole('button').textContent).toBe('⏱ 1:20')
  })

  it('toggles between the compact and the hh:mm:ss display when pressed', () => {
    render(<TimerBar startedAt={START} />)
    const button = screen.getByRole('button')
    fireEvent.click(button)
    expect(button.textContent).toBe('00:01:15')
    fireEvent.click(button)
    expect(button.textContent).toBe('⏱ 1:15')
  })

  it('catches up at once when the page becomes visible again', () => {
    render(<TimerBar startedAt={START} />)
    // A frozen tab does not tick: jump the clock without running the interval.
    vi.setSystemTime(START + 3_600_000 + 5_000)
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.getByRole('button').textContent).toBe('⏱ 60:05')
  })

  it('stops ticking after it unmounts', () => {
    const { unmount } = render(<TimerBar startedAt={START} />)
    unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

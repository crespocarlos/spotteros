import { act, cleanup, render } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { POLL_MAX_MS, POLL_START_MS, pollDelay, useBackoffPoll } from './useBackoffPoll'

let hidden = false
const setHidden = (value: boolean) => {
  hidden = value
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  hidden = false
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const Probe = ({ cb, enabled = true }: { cb: () => void; enabled?: boolean }) => {
  useBackoffPoll(cb, enabled)
  return null
}
const advance = (ms: number) =>
  act(async () => {
    vi.advanceTimersByTime(ms)
  })

describe('pollDelay', () => {
  it('starts at 5 s, grows by 1.5 and stops at 60 s (no jitter at random 0.5)', () => {
    const seq = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => pollDelay(n, 0.5))
    expect(seq.slice(0, 4)).toEqual([5000, 7500, 11250, 16875])
    expect(Math.max(...seq)).toBe(POLL_MAX_MS)
    expect(seq.at(-1)).toBe(POLL_MAX_MS)
  })

  it('jitters by at most 20 percent either way and never above 60 s', () => {
    expect(pollDelay(0, 0)).toBe(POLL_START_MS * 0.8)
    expect(pollDelay(0, 1)).toBe(POLL_START_MS * 1.2)
    expect(pollDelay(20, 1)).toBe(POLL_MAX_MS)
  })
})

describe('useBackoffPoll', () => {
  it('polls with growing waits', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const cb = vi.fn()
    render(<Probe cb={cb} />)
    await advance(4_999)
    expect(cb).not.toHaveBeenCalled()
    await advance(1)
    expect(cb).toHaveBeenCalledTimes(1)
    await advance(7_499)
    expect(cb).toHaveBeenCalledTimes(1)
    await advance(1)
    expect(cb).toHaveBeenCalledTimes(2)
  })

  it('pauses while the document is hidden and asks once when it is visible again', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    const cb = vi.fn()
    render(<Probe cb={cb} />)
    await act(async () => setHidden(true))
    await advance(300_000)
    expect(cb).not.toHaveBeenCalled()
    await act(async () => setHidden(false))
    expect(cb).toHaveBeenCalledTimes(1)
    await advance(7_500)
    expect(cb).toHaveBeenCalledTimes(2)
  })

  it('stops on unmount and when disabled', async () => {
    const cb = vi.fn()
    const view = render(<Probe cb={cb} />)
    view.unmount()
    await advance(120_000)
    expect(cb).not.toHaveBeenCalled()
    render(<Probe cb={cb} enabled={false} />)
    await advance(120_000)
    expect(cb).not.toHaveBeenCalled()
  })
})

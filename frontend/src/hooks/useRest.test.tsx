import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RestBar } from '../components/RestBar'
import { resetAudio } from '../utils/beep'
import { useRest } from './useRest'

const KEY = 'workout_1'
const T0 = new Date('2026-01-05T10:00:00Z').getTime()

let renders = 0
const Harness = ({ seconds = 90 }: { seconds?: number }) => {
  const rest = useRest(KEY)
  renders += 1
  return (
    <div>
      <button type="button" onClick={() => rest.start(seconds, 'day-0-ex-0')}>
        tick
      </button>
      <button type="button" onClick={() => rest.cancelFor('day-0-ex-0')}>
        untick same
      </button>
      <button type="button" onClick={() => rest.cancelFor('day-0-ex-1')}>
        untick other
      </button>
      <RestBar rest={rest} />
    </div>
  )
}

const oscillators: { start: ReturnType<typeof vi.fn> }[] = []
let created = 0
let resumed = 0
let vibrate: ReturnType<typeof vi.fn>
const contexts: FakeAudioContext[] = []
let initialState = 'suspended'

class FakeAudioContext {
  state = initialState
  currentTime = 0
  destination = {}
  constructor() {
    created += 1
    contexts.push(this)
  }
  resume() {
    resumed += 1
    this.state = 'running'
    return Promise.resolve()
  }
  createOscillator() {
    const osc = {
      frequency: { value: 0 },
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
    }
    oscillators.push(osc)
    return osc
  }
  createGain() {
    return { gain: { value: 0 }, connect: vi.fn() }
  }
}

const advance = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(T0)
  localStorage.clear()
  oscillators.length = 0
  contexts.length = 0
  initialState = 'suspended'
  renders = 0
  created = 0
  resumed = 0
  resetAudio()
  vibrate = vi.fn()
  vi.stubGlobal('AudioContext', FakeAudioContext)
  Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'vibrate')
})

describe('useRest and RestBar', () => {
  it('shows nothing until an exercise is completed, then counts down', () => {
    render(<Harness />)
    expect(screen.queryByRole('timer')).toBeNull()
    fireEvent.click(screen.getByText('tick'))
    expect(screen.getByRole('timer').textContent).toContain('1:30')
    advance(10_000)
    expect(screen.getByRole('timer').textContent).toContain('1:20')
  })

  it('stores restEndsAt under the block key and survives a reload', () => {
    const { unmount } = render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    expect(JSON.parse(localStorage.getItem(`${KEY}::rest`) ?? '{}').restEndsAt).toBe(T0 + 90_000)
    unmount()
    vi.setSystemTime(T0 + 30_000)
    render(<Harness />)
    expect(screen.getByRole('timer').textContent).toContain('1:00')
  })

  it('+15 s extends the rest and Skip removes the bar and the stored value', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    fireEvent.click(screen.getByText('+15 s'))
    expect(screen.getByRole('timer').textContent).toContain('1:45')
    fireEvent.click(screen.getByText('Skip'))
    expect(screen.queryByRole('timer')).toBeNull()
    expect(localStorage.getItem(`${KEY}::rest`)).toBeNull()
  })

  it('unlocks audio on the tap that starts the rest', () => {
    render(<Harness />)
    expect(created).toBe(0)
    fireEvent.click(screen.getByText('tick'))
    expect(created).toBe(1)
    expect(resumed).toBe(1)
    fireEvent.click(screen.getByText('Skip'))
    fireEvent.click(screen.getByText('tick'))
    expect(created).toBe(1)
  })

  it('at zero: a double beep, a vibration and a solid green bar', () => {
    render(<Harness seconds={5} />)
    fireEvent.click(screen.getByText('tick'))
    advance(4_000)
    expect(vibrate).not.toHaveBeenCalled()
    advance(1_500)
    expect(oscillators).toHaveLength(2)
    expect(vibrate).toHaveBeenCalledWith(200)
    const bar = screen.getByRole('timer')
    expect(bar.dataset.done).toBe('true')
    // Solid, not pulsing: a fading panel would fail the contrast it was made for.
    expect(bar.className).toContain('bg-success-strong')
    expect(bar.className).not.toContain('animate-pulse')
    expect(bar.textContent).toContain('Rest over')
    expect(localStorage.getItem(`${KEY}::rest`)).toBeNull()
    // It fires once.
    advance(2_000)
    expect(oscillators).toHaveLength(2)
    expect(vibrate).toHaveBeenCalledTimes(1)
  })

  it('still turns done and does not throw where navigator.vibrate does not exist (iOS)', () => {
    Reflect.deleteProperty(navigator, 'vibrate')
    render(<Harness seconds={2} />)
    fireEvent.click(screen.getByText('tick'))
    advance(2_500)
    expect(screen.getByRole('timer').dataset.done).toBe('true')
  })

  it('the finished bar disappears by itself after a few seconds', () => {
    render(<Harness seconds={1} />)
    fireEvent.click(screen.getByText('tick'))
    advance(1_500)
    expect(screen.getByRole('timer')).toBeTruthy()
    advance(9_000)
    expect(screen.queryByRole('timer')).toBeNull()
  })

  it('a rest that ended while the app was closed is dropped, with no late beep', () => {
    localStorage.setItem(`${KEY}::rest`, JSON.stringify({ restEndsAt: T0 - 1000, total: 60 }))
    render(<Harness />)
    expect(screen.queryByRole('timer')).toBeNull()
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('catches up when the page becomes visible again after the end time', () => {
    render(<Harness seconds={30} />)
    fireEvent.click(screen.getByText('tick'))
    vi.setSystemTime(T0 + 40_000) // timers were frozen in the background
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.getByRole('timer').dataset.done).toBe('true')
  })
})

describe('audio on iOS, where a context is "interrupted" after the app was away', () => {
  it('resumes an interrupted context when a rest starts', () => {
    initialState = 'interrupted'
    render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    expect(resumed).toBe(1)
  })

  it('resumes it again at the end of the rest, before the beep', () => {
    render(<Harness seconds={5} />)
    fireEvent.click(screen.getByText('tick'))
    expect(resumed).toBe(1)
    const context = contexts[0]
    if (context) context.state = 'interrupted' // a lock screen or a call in the middle
    advance(5_500)
    expect(resumed).toBe(2)
    expect(oscillators).toHaveLength(2)
  })

  it('+15 s, Skip and Dismiss keep the audio unlocked', () => {
    render(<Harness seconds={5} />)
    fireEvent.click(screen.getByText('tick'))
    const interrupt = (): void => {
      const context = contexts[0]
      if (context) context.state = 'interrupted'
    }
    interrupt()
    fireEvent.click(screen.getByText('+15 s'))
    expect(resumed).toBe(2)
    interrupt()
    fireEvent.click(screen.getByText('Skip'))
    expect(resumed).toBe(3)
    fireEvent.click(screen.getByText('tick'))
    advance(25_000) // finished, the bar shows Dismiss
    interrupt()
    const before = resumed
    fireEvent.click(screen.getByText('Dismiss'))
    expect(resumed).toBe(before + 1)
  })
})

describe('the rest bar for people and screen readers', () => {
  it('has a visible Rest label, and announces only when the rest is over', () => {
    render(<Harness seconds={3} />)
    fireEvent.click(screen.getByText('tick'))
    expect(screen.getByText('Rest')).toBeTruthy()
    const status = screen.getByRole('status')
    expect(status.textContent).toBe('')
    expect(screen.getByRole('timer').getAttribute('aria-live')).toBe('off')
    advance(3_500)
    expect(screen.getByRole('status').textContent).toBe('Rest over')
  })
})

describe('unticking the exercise that started the rest', () => {
  const ENDS = 90_000

  it('the same exercise: the bar and the stored rest go, and nothing beeps later', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    expect(screen.getByRole('timer')).toBeTruthy()
    fireEvent.click(screen.getByText('untick same'))
    expect(screen.queryByRole('timer')).toBeNull()
    expect(localStorage.getItem(`${KEY}::rest`)).toBeNull()
    advance(ENDS + 5_000)
    expect(oscillators).toHaveLength(0)
    expect(vibrate).not.toHaveBeenCalled()
  })

  it('another exercise: the rest keeps running', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    fireEvent.click(screen.getByText('untick other'))
    expect(screen.getByRole('timer').textContent).toContain('1:30')
    expect(localStorage.getItem(`${KEY}::rest`)).not.toBeNull()
  })

  it('tick, untick, tick starts a fresh full-length rest', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    advance(30_000)
    fireEvent.click(screen.getByText('untick same'))
    fireEvent.click(screen.getByText('tick'))
    expect(screen.getByRole('timer').textContent).toContain('1:30')
    advance(ENDS - 1_000)
    expect(oscillators).toHaveLength(0)
    advance(1_500)
    expect(oscillators).toHaveLength(2)
  })

  it('still cancels after a reload between the tick and the untick', () => {
    const { unmount } = render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    unmount()
    vi.setSystemTime(T0 + 10_000)
    render(<Harness />)
    expect(screen.getByRole('timer').textContent).toContain('1:20')
    fireEvent.click(screen.getByText('untick same'))
    expect(screen.queryByRole('timer')).toBeNull()
    expect(localStorage.getItem(`${KEY}::rest`)).toBeNull()
    advance(ENDS)
    expect(oscillators).toHaveLength(0)
  })

  it('also hides a rest that already finished and is still showing "Rest over"', () => {
    render(<Harness seconds={2} />)
    fireEvent.click(screen.getByText('tick'))
    advance(2_500)
    expect(screen.getByRole('timer').dataset.done).toBe('true')
    fireEvent.click(screen.getByText('untick same'))
    expect(screen.queryByRole('timer')).toBeNull()
  })
})

describe('re-rendering', () => {
  it('renders only when the whole-second remainder changes, not every 250 ms', () => {
    render(<Harness />)
    fireEvent.click(screen.getByText('tick'))
    const before = renders
    advance(750) // three internal checks inside the same second
    expect(renders).toBe(before)
    advance(300) // crosses a second boundary
    expect(renders).toBe(before + 1)
    advance(5_000)
    expect(renders - before).toBeLessThanOrEqual(7) // one per second, not four
  })
})

import { act, cleanup, fireEvent, render } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HINT_DELAY_MS, SwipeRow } from './SwipeRow'

const reduced = (matches: boolean): void => {
  vi.stubGlobal('matchMedia', () => ({
    matches,
    addEventListener() {},
    removeEventListener() {},
  }))
}

// A stand-in for IntersectionObserver that reports the row as on screen (or not) when observed.
let onScreen = true
class FakeObserver {
  cb: (e: { isIntersecting: boolean; intersectionRatio: number }[]) => void
  constructor(cb: (e: { isIntersecting: boolean; intersectionRatio: number }[]) => void) {
    this.cb = cb
  }
  observe(): void {
    this.cb([{ isIntersecting: onScreen, intersectionRatio: onScreen ? 1 : 0 }])
  }
  disconnect(): void {}
}

beforeEach(() => {
  vi.useFakeTimers()
  reduced(false)
  onScreen = true
  vi.stubGlobal('IntersectionObserver', FakeObserver)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const row = (props: { hint?: boolean; onHintPlayed?: () => void } = {}) =>
  render(
    <SwipeRow
      checked={false}
      onToggle={() => {}}
      hint={props.hint ?? true}
      onHintPlayed={props.onHintPlayed}
    >
      <p>row</p>
    </SwipeRow>,
  )
const surface = (c: Element): HTMLElement => c.querySelector('.touch-pan-y') as HTMLElement
const run = (ms: number): void => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

describe('the first swipe hint', () => {
  it('waits for the row to have been still on screen, then plays once with the reveal', () => {
    const played = vi.fn()
    const { container } = row({ onHintPlayed: played })
    run(HINT_DELAY_MS - 100)
    expect(surface(container).className).not.toContain('motion-swipe-peek')
    run(100)
    expect(surface(container).className).toContain('motion-swipe-peek')
    expect(container.querySelector('.motion-swipe-peek-reveal')).not.toBeNull()
    expect(played).toHaveBeenCalledTimes(1)
    // One run, not two: when the animation ends the class is gone and never comes back.
    fireEvent.animationEnd(surface(container))
    expect(surface(container).className).not.toContain('motion-swipe-peek')
    run(10 * HINT_DELAY_MS)
    expect(surface(container).className).not.toContain('motion-swipe-peek')
    expect(played).toHaveBeenCalledTimes(1)
  })

  it('a scroll or a touch elsewhere restarts the wait', () => {
    const { container } = row()
    run(HINT_DELAY_MS - 100)
    fireEvent.scroll(window)
    run(HINT_DELAY_MS - 100)
    expect(surface(container).className).not.toContain('motion-swipe-peek')
    run(100)
    expect(surface(container).className).toContain('motion-swipe-peek')
  })

  it('is dropped at once on pointerdown, so the finger moves the row', () => {
    const { container } = row()
    run(HINT_DELAY_MS)
    expect(surface(container).className).toContain('motion-swipe-peek')
    vi.spyOn(surface(container), 'getBoundingClientRect').mockReturnValue({
      width: 300,
    } as DOMRect)
    fireEvent.pointerDown(surface(container), { pointerId: 1, clientX: 280, clientY: 50 })
    expect(surface(container).className).not.toContain('motion-swipe-peek')
    expect(container.querySelector('.motion-swipe-peek-reveal')).toBeNull()
  })

  it('is dropped when it is no longer wanted (an exercise was completed)', () => {
    const { container, rerender } = row()
    run(HINT_DELAY_MS)
    expect(surface(container).className).toContain('motion-swipe-peek')
    rerender(
      <SwipeRow checked={false} onToggle={() => {}} hint={false}>
        <p>row</p>
      </SwipeRow>,
    )
    expect(surface(container).className).not.toContain('motion-swipe-peek')
  })

  it('never plays while the row is off screen', () => {
    onScreen = false
    const { container } = row()
    run(10 * HINT_DELAY_MS)
    expect(surface(container).className).not.toContain('motion-swipe-peek')
  })

  it('has no animation at all under reduced motion', () => {
    reduced(true)
    const { container } = row()
    run(10 * HINT_DELAY_MS)
    expect(surface(container).className).not.toContain('motion-swipe-peek')
    expect(container.querySelector('.motion-swipe-peek-reveal')).toBeNull()
  })

  it('does not play when it was not asked for, nor on a preview row', () => {
    const off = row({ hint: false })
    run(2 * HINT_DELAY_MS)
    expect(surface(off.container).className).not.toContain('motion-swipe-peek')
    cleanup()
    const { container } = render(
      <SwipeRow checked={false} hint>
        <p>row</p>
      </SwipeRow>,
    )
    run(2 * HINT_DELAY_MS)
    expect(surface(container).className).not.toContain('motion-swipe-peek')
  })
})

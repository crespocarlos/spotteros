import { afterEach, describe, expect, it, vi } from 'vitest'
import { prefersReducedMotion, sheetMotionSupported, withTransition } from './motion'

const reduced = (matches: boolean): void => {
  vi.stubGlobal('matchMedia', () => ({ matches }))
}
const viewTransitions = (impl?: (cb: () => Promise<void>) => unknown): void => {
  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: impl,
  })
}

afterEach(() => {
  viewTransitions(undefined)
  vi.unstubAllGlobals()
})

describe('prefersReducedMotion', () => {
  it('reads the media query', () => {
    reduced(true)
    expect(prefersReducedMotion()).toBe(true)
    reduced(false)
    expect(prefersReducedMotion()).toBe(false)
  })
})

describe('withTransition', () => {
  it('falls back to running the change when startViewTransition is missing', () => {
    reduced(false)
    viewTransitions(undefined)
    const change = vi.fn()
    withTransition(change)
    expect(change).toHaveBeenCalledTimes(1)
  })

  it('runs the change inside a view transition when the browser has them', () => {
    reduced(false)
    const start = vi.fn((cb: () => Promise<void>) => void cb())
    viewTransitions(start)
    const change = vi.fn()
    withTransition(change)
    expect(start).toHaveBeenCalledTimes(1)
    expect(change).toHaveBeenCalledTimes(1)
  })

  it('does not start a view transition under reduced motion, and still makes the change', () => {
    reduced(true)
    const start = vi.fn()
    viewTransitions(start)
    const change = vi.fn()
    withTransition(change)
    expect(start).not.toHaveBeenCalled()
    expect(change).toHaveBeenCalledTimes(1)
  })

  it('runs the change once when starting the transition throws', () => {
    reduced(false)
    viewTransitions(() => {
      throw new Error('InvalidStateError')
    })
    const change = vi.fn()
    withTransition(change)
    expect(change).toHaveBeenCalledTimes(1)
  })
})

describe('withTransition with a name', () => {
  it('names the marked element only until the transition has finished', async () => {
    reduced(false)
    document.body.innerHTML = '<div data-transition-name="workout-card"></div>'
    const el = document.querySelector('div') as HTMLElement
    let finish: () => void = () => {}
    viewTransitions((cb) => {
      void cb()
      return { finished: new Promise<void>((r) => (finish = r)) }
    })
    expect(el.style.viewTransitionName).toBeFalsy()
    withTransition(() => {}, 'workout-card')
    expect(el.style.viewTransitionName).toBe('workout-card')
    finish()
    await new Promise((r) => setTimeout(r, 0))
    expect(el.style.viewTransitionName).toBeFalsy()
    document.body.innerHTML = ''
  })

  it('never names it when no transition runs', () => {
    reduced(true)
    document.body.innerHTML = '<div data-transition-name="workout-card"></div>'
    withTransition(() => {}, 'workout-card')
    expect((document.querySelector('div') as HTMLElement).style.viewTransitionName).toBeFalsy()
    document.body.innerHTML = ''
  })
})

describe('sheetMotionSupported', () => {
  it('is off under reduced motion and where the CSS features are missing', () => {
    reduced(true)
    expect(sheetMotionSupported()).toBe(false)
    reduced(false)
    expect(sheetMotionSupported()).toBe(false)
  })
})

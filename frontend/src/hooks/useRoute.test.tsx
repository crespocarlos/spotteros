import { act, cleanup, render } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetEntries } from '../nav'
import { type FakeHistory, installFakeHistory } from '../testing/fakeHistory'
import { parseRoute, type Route, routeHash, useRoute } from './useRoute'

let fake: FakeHistory

beforeEach(() => {
  fake = installFakeHistory()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
})

afterEach(() => {
  cleanup()
  resetEntries()
  Object.defineProperty(document, 'startViewTransition', { configurable: true, value: undefined })
  vi.unstubAllGlobals()
})

describe('parseRoute', () => {
  const cases: [string, Route][] = [
    ['#/today', 'today'],
    ['#/plan', 'plan'],
    ['#/progress', 'progress'],
    ['#/privacy', 'privacy'],
    ['', 'today'],
    ['#', 'today'],
    ['#/nope', 'today'],
    ['#plan', 'plan'],
    ['#/plan/extra', 'today'],
  ]
  for (const [hash, route] of cases) {
    it(`${JSON.stringify(hash)} is ${route}`, () => expect(parseRoute(hash)).toBe(route))
  }
})

describe('useRoute', () => {
  let api: ReturnType<typeof useRoute>
  const Probe = () => {
    api = useRoute()
    return <p>{api.route}</p>
  }

  it('moves between routes inside a view transition when the browser has them', () => {
    const start = vi.fn((cb: () => Promise<void>) => void cb())
    Object.defineProperty(document, 'startViewTransition', { configurable: true, value: start })
    render(<Probe />)
    act(() => api.setRoute('plan'))
    expect(start).toHaveBeenCalledTimes(1)
    expect(fake.hash).toBe(routeHash('plan'))
    expect(fake.length).toBe(1)
  })

  it('still moves when the browser has no view transitions', () => {
    render(<Probe />)
    act(() => api.setRoute('progress'))
    expect(api.route).toBe('progress')
    expect(fake.hash).toBe('#/progress')
  })

  it('does not touch the history when asked for the route it is already on', () => {
    render(<Probe />)
    const replace = vi.spyOn(fake, 'replaceState')
    act(() => api.setRoute('today'))
    expect(replace).not.toHaveBeenCalled()
  })
})

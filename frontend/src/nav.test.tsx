import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  adoptEntry,
  hasEntry,
  onPopped,
  pushEntry,
  releaseEntry,
  replaceHash,
  resetEntries,
  subscribeRoute,
} from './nav'
import { type FakeHistory, installFakeHistory, settle } from './testing/fakeHistory'

let fake: FakeHistory

const flush = settle

beforeEach(() => {
  fake = installFakeHistory()
})

afterEach(() => {
  resetEntries()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('releasing entries', () => {
  it('releasing a lower token pops every entry above it with one go(-n)', async () => {
    const go = vi.spyOn(fake, 'go')
    const a = pushEntry({ workoutActive: true })
    const b = pushEntry({ modal: true })
    const c = pushEntry({ modal: true })
    expect(fake.index).toBe(3)
    releaseEntry(a)
    expect(go).toHaveBeenCalledTimes(1)
    expect(go).toHaveBeenCalledWith(-3)
    await flush()
    expect(fake.index).toBe(0)
    expect([a, b, c].some(hasEntry)).toBe(false)
  })

  it('releasing a token that was already dropped does nothing', async () => {
    const a = pushEntry({ workoutActive: true })
    const b = pushEntry({ modal: true })
    releaseEntry(a)
    await flush()
    const go = vi.spyOn(fake, 'go')
    releaseEntry(b)
    releaseEntry(a)
    expect(go).not.toHaveBeenCalled()
    expect(fake.index).toBe(0)
  })

  it('adopts an entry the browser kept across a reload, and pops it once', async () => {
    fake.pushState({ workoutActive: true }, '') // kept by a build that stamped no kind
    resetEntries() // the page reloads on that entry
    const token = adoptEntry()
    expect(hasEntry(token)).toBe(true)
    expect(fake.length).toBe(2)
    expect(fake.state).toMatchObject({ workoutActive: true, navToken: token })
    releaseEntry(token)
    await flush()
    expect(fake.index).toBe(0)
  })

  it('a genuine Back removes the newest entry from the stack', async () => {
    const a = pushEntry({ workoutActive: true })
    const b = pushEntry({ modal: true })
    fake.back()
    await flush()
    expect(hasEntry(b)).toBe(false)
    expect(hasEntry(a)).toBe(true)
  })
})

describe('the window around our own pops', () => {
  it('a push made while our pop is on its way waits for it, then lands above the right entry', async () => {
    const a = pushEntry({ workoutActive: true })
    releaseEntry(a)
    const b = pushEntry({ modal: true })
    expect(hasEntry(b)).toBe(true)
    expect(fake.length).toBe(2) // not pushed yet: it would be popped instead of a
    await flush()
    expect(fake.index).toBe(1)
    expect(fake.length).toBe(2)
    expect(fake.state).toMatchObject({ modal: true, navToken: b })
  })

  it('a deferred push is flushed by the timer when the pop never lands', () => {
    vi.useFakeTimers()
    vi.spyOn(fake, 'go').mockImplementation(() => {}) // the pop is lost
    const a = pushEntry({ workoutActive: true })
    releaseEntry(a)
    const b = pushEntry({ modal: true })
    expect(fake.length).toBe(2)
    expect(hasEntry(b)).toBe(true)
    vi.advanceTimersByTime(1500)
    expect(fake.length).toBe(3)
    expect(fake.state).toMatchObject({ modal: true, navToken: b })
  })

  it('after the window a lost pop no longer hides a genuine Back', async () => {
    vi.useFakeTimers()
    const go = vi.spyOn(fake, 'go').mockImplementation(() => {})
    const a = pushEntry({ workoutActive: true })
    releaseEntry(a) // the pop is lost: ownPops stays at 1 for the window
    vi.advanceTimersByTime(2000)
    go.mockRestore()
    const b = pushEntry({ modal: true }) // no longer deferred
    expect(fake.length).toBe(3)
    fake.back()
    await flush()
    expect(hasEntry(b)).toBe(false) // the Back was the person's, not swallowed as ours
  })

  it('a popstate that does not land where our pop should is a genuine Back, even inside the window', async () => {
    const a = pushEntry({ workoutActive: true })
    const b = pushEntry({ modal: true })
    vi.spyOn(fake, 'go').mockImplementationOnce(() => {}) // our go(-1) for b is lost
    releaseEntry(b)
    // The person presses Back twice at once: it lands below `a`, not where our pop would have.
    const go = fake.go.bind(fake)
    vi.restoreAllMocks()
    go(-2)
    await flush()
    expect(hasEntry(a)).toBe(false)
  })
})

const mark = (token: number, kind: 'overlay' | 'route', depth: number, extra = {}) => ({
  navToken: token,
  navKind: kind,
  navDepth: depth,
  ...extra,
})

describe('entry kinds and the first entry', () => {
  it('marks the first entry as a route and each push as an overlay with its depth', () => {
    pushEntry({ modal: true })
    expect(fake.state).toMatchObject({ modal: true, navKind: 'overlay', navDepth: 1 })
    const second = pushEntry({ modal: true })
    expect(fake.state).toMatchObject({ navToken: second, navDepth: 2 })
    expect(fake.length).toBe(3)
  })

  it('replaceHash changes the hash of the current entry and never grows the history', () => {
    const seen = vi.fn()
    subscribeRoute(seen)
    pushEntry({ modal: true })
    const length = fake.length
    replaceHash('#/plan')
    replaceHash('#/progress')
    replaceHash('#/today')
    expect(fake.length).toBe(length)
    expect(fake.hash).toBe('#/today')
    expect(seen).toHaveBeenCalledTimes(3)
    expect(fake.state).toMatchObject({ modal: true, navKind: 'overlay' })
  })
})

describe('publishing pops to the owner', () => {
  it('tells the owner of the newest entry when Back removes it, and nobody else', async () => {
    const workout = pushEntry({ workoutActive: true })
    const sheet = pushEntry({ modal: true })
    const onWorkout = vi.fn()
    const onSheet = vi.fn()
    onPopped(workout, onWorkout)
    onPopped(sheet, onSheet)
    fake.back()
    await flush()
    expect(onSheet).toHaveBeenCalledTimes(1)
    expect(onWorkout).not.toHaveBeenCalled()
    expect(hasEntry(workout)).toBe(true)
  })

  it('does not tell an owner that released its own entry', async () => {
    const token = pushEntry({ modal: true })
    const cb = vi.fn()
    onPopped(token, cb)
    releaseEntry(token)
    await flush()
    expect(cb).not.toHaveBeenCalled()
  })

  it('tells every overlay a multi-step Back removed, newest first', async () => {
    const a = pushEntry({ workoutActive: true })
    const b = pushEntry({ modal: true })
    const order: string[] = []
    onPopped(a, () => order.push('a'))
    onPopped(b, () => order.push('b'))
    fake.go(-2)
    await flush()
    expect(order).toEqual(['b', 'a'])
  })

  it('an unsubscribed owner is not called', async () => {
    const token = pushEntry({ modal: true })
    const cb = vi.fn()
    onPopped(token, cb)()
    fake.back()
    await flush()
    expect(cb).not.toHaveBeenCalled()
  })
})

describe('after a reload', () => {
  it('adopts the kept workout entry once and pops it once', async () => {
    resetEntries()
    fake = installFakeHistory({
      entries: [
        { state: mark(1, 'route', 0) },
        { state: mark(2, 'overlay', 1, { workoutActive: true }) },
      ],
    })
    const token = adoptEntry()
    expect(fake.length).toBe(2)
    expect(hasEntry(token)).toBe(true)
    const cb = vi.fn()
    onPopped(token, cb)
    releaseEntry(token)
    await flush()
    expect(fake.index).toBe(0)
    expect(cb).not.toHaveBeenCalled()
    // A second claim has no kept entry left and pushes a new one.
    adoptEntry()
    expect(fake.length).toBe(2)
  })

  it('a reload with a sheet open does not leave an owned orphan: the entry goes neutral', async () => {
    fake = installFakeHistory({
      entries: [
        { state: mark(1, 'route', 0) },
        { state: mark(2, 'overlay', 1, { workoutActive: true }) },
        { state: mark(3, 'overlay', 2, { modal: true }) },
      ],
    })
    const newToken = pushEntry({ modal: true })
    // The old sheet entry is a plain route entry now, and the new sheet sits above it.
    expect(fake.length).toBe(4)
    expect(hasEntry(newToken)).toBe(true)
    releaseEntry(newToken)
    await flush()
    expect(fake.index).toBe(2)
    expect(fake.state).toMatchObject({ navKind: 'route', navDepth: 2 })
    expect(fake.state).not.toMatchObject({ modal: true })
  })

  it('Back from that neutral entry skips the kept workout entry nobody claimed', async () => {
    fake = installFakeHistory({
      entries: [
        { state: mark(1, 'route', 0) },
        { state: mark(2, 'overlay', 1, { workoutActive: true }) },
        { state: mark(3, 'overlay', 2, { modal: true }) },
      ],
    })
    expect(fake.state).toMatchObject({ navKind: 'route', navDepth: 2 })
    fake.back()
    await flush()
    await flush() // the second hop, off the kept workout entry
    expect(fake.index).toBe(0)
  })

  it('a reload on a route entry keeps it as the bottom without claiming anything', () => {
    fake = installFakeHistory({ entries: [{ state: mark(7, 'route', 0), hash: '#/plan' }] })
    const token = pushEntry({ modal: true })
    expect(fake.state).toMatchObject({ navToken: token, navDepth: 1 })
    expect(fake.hash).toBe('#/plan')
  })
})

describe('hash edits and Forward', () => {
  it('a hand-edited hash is a route entry: the open sheet stays and keeps its entry', async () => {
    const sheet = pushEntry({ modal: true })
    const cb = vi.fn()
    onPopped(sheet, cb)
    const routes = vi.fn()
    subscribeRoute(routes)
    fake.editHash('#/plan')
    await flush()
    expect(fake.hash).toBe('#/plan')
    expect(hasEntry(sheet)).toBe(true)
    expect(cb).not.toHaveBeenCalled()
    expect(routes).toHaveBeenCalled()
    expect(fake.state).toMatchObject({ navKind: 'route', navDepth: 2 })
  })

  it('Back from an edited hash lands on the sheet entry without closing the sheet', async () => {
    const sheet = pushEntry({ modal: true })
    const cb = vi.fn()
    onPopped(sheet, cb)
    fake.editHash('#/plan')
    await flush()
    fake.back()
    await flush()
    expect(cb).not.toHaveBeenCalled()
    expect(hasEntry(sheet)).toBe(true)
    expect(fake.index).toBe(1)
  })

  it('releasing a sheet that has a route entry above it pops both', async () => {
    const sheet = pushEntry({ modal: true })
    fake.editHash('#/plan')
    await flush()
    const go = vi.spyOn(fake, 'go')
    releaseEntry(sheet)
    expect(go).toHaveBeenCalledWith(-2)
    await flush()
    expect(fake.index).toBe(0)
  })

  it('Forward onto a sheet that was already closed steps back off it', async () => {
    const sheet = pushEntry({ modal: true })
    const cb = vi.fn()
    onPopped(sheet, cb)
    fake.back()
    await flush()
    expect(cb).toHaveBeenCalledTimes(1)
    fake.forward()
    await flush()
    await flush() // the hop back off the closed sheet
    expect(fake.index).toBe(0)
    expect(hasEntry(sheet)).toBe(false)
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('Forward onto a route entry is accepted and tells the route subscribers', async () => {
    fake.editHash('#/plan')
    await flush()
    fake.back()
    await flush()
    const routes = vi.fn()
    subscribeRoute(routes)
    fake.forward()
    await flush()
    expect(fake.index).toBe(1)
    expect(fake.hash).toBe('#/plan')
    expect(routes).toHaveBeenCalled()
  })

  it('pushing a sheet after Forward onto a route lands above it', async () => {
    fake.editHash('#/plan')
    await flush()
    const sheet = pushEntry({ modal: true })
    expect(fake.state).toMatchObject({ navToken: sheet, navDepth: 2 })
  })
})

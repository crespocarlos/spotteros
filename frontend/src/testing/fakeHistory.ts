import { act } from '@testing-library/preact'
import { vi } from 'vitest'
import { hasEntry, resetEntries } from '../nav'

// A history stack for tests: `go` moves the index and fires `popstate` in a later task, both resolved then (as a
// browser does), so Back, a sheet popping its own entry and a workout popping its own can be tested.

export interface FakeHistory {
  readonly length: number
  readonly state: unknown
  readonly index: number
  /** The hash of the current entry (what `location.hash` reads while this history is installed). */
  readonly hash: string
  scrollRestoration: 'auto' | 'manual'
  pushState(state: unknown, title: string, url?: string | null): void
  replaceState(state: unknown, title: string, url?: string | null): void
  go(delta: number): void
  back(): void
  forward(): void
  /** The person edits the address to a new hash: a new entry with no state, `popstate`, `hashchange`. */
  editHash(hash: string): void
}

/** What the page held before it was "reloaded": entries with their state and hash. */
export interface FakeHistorySeed {
  entries: { state: unknown; hash?: string }[]
  index?: number
}

/** How long a `go` takes to land: later than the render that follows the call, as in a browser. */
const POP_DELAY_MS = 5

const createFakeHistory = (seed?: FakeHistorySeed): FakeHistory => {
  const entries: unknown[] = seed ? seed.entries.map((e) => e.state) : [null]
  const hashes: string[] = seed ? seed.entries.map((e) => e.hash ?? '') : ['']
  let index = seed?.index ?? entries.length - 1
  const fire = (fromHash: string): void => {
    window.dispatchEvent(new PopStateEvent('popstate'))
    if (hashes[index] !== fromHash) window.dispatchEvent(new Event('hashchange'))
  }
  const urlHash = (url?: string | null): string | undefined =>
    typeof url === 'string' && url.startsWith('#') ? url : undefined
  // The target is resolved when the queued task runs, as a browser does: a push or another `go`
  // made in between changes where this one lands (clamped to the stack).
  const go = (delta: number): void => {
    // A later task, as in a browser: a microtask would land before the effects of the render that
    // follows the call, and hide every ordering bug between a pop and a push.
    setTimeout(() => {
      // A task left over from a test that already uninstalled this history does nothing.
      if (globalThis.history !== api) return
      const target = Math.max(0, Math.min(entries.length - 1, index + delta))
      if (target === index) return
      const before = hashes[index] ?? ''
      index = target
      fire(before)
    }, POP_DELAY_MS)
  }
  const api: FakeHistory = {
    get length() {
      return entries.length
    },
    get state() {
      return entries[index]
    },
    get index() {
      return index
    },
    get hash() {
      return hashes[index] ?? ''
    },
    scrollRestoration: 'auto',
    pushState(state, _title, url) {
      const hash = urlHash(url) ?? hashes[index] ?? ''
      entries.length = index + 1
      hashes.length = index + 1
      entries.push(state)
      hashes.push(hash)
      index += 1
    },
    replaceState(state, _title, url) {
      entries[index] = state
      hashes[index] = urlHash(url) ?? hashes[index] ?? ''
    },
    editHash(hash) {
      setTimeout(() => {
        if (globalThis.history !== api) return
        const before = hashes[index] ?? ''
        entries.length = index + 1
        hashes.length = index + 1
        entries.push(null)
        hashes.push(hash)
        index += 1
        fire(before)
      }, POP_DELAY_MS)
    },
    go,
    back: () => go(-1),
    forward: () => go(1),
  }
  return api
}

/** Replace the global `history` with a fake one; call `unstubAllGlobals` (vitest) to undo. */
export const installFakeHistory = (seed?: FakeHistorySeed): FakeHistory => {
  // The module under test reads the history it finds; a new history means a new page load.
  resetEntries()
  const fake = createFakeHistory(seed)
  vi.stubGlobal('history', fake)
  // `location.hash` follows the current entry, as in a browser.
  const real = window.location
  vi.stubGlobal('location', {
    get hash() {
      return fake.hash
    },
    href: real.href,
    origin: real.origin,
    pathname: real.pathname,
    search: real.search,
    reload: () => {},
  })
  hasEntry(0) // the page "loads": the module reads the entry it finds
  return fake
}

/**
 * Let the pending `go` tasks and the renders they cause finish (real or fake timers). The first
 * round renders and runs the effects that the action caused (a sheet pushing its entry) while the
 * pop is still on its way; only then does the pop land.
 */
export const settle = async (): Promise<void> => {
  const microtasks = async (): Promise<void> => {
    for (let i = 0; i < 4; i++) await Promise.resolve()
  }
  await act(microtasks)
  await act(async () => {
    if (vi.isFakeTimers()) vi.advanceTimersByTime(POP_DELAY_MS)
    else await new Promise<void>((resolve) => setTimeout(resolve, POP_DELAY_MS * 2))
  })
  await act(microtasks)
}

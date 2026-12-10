// The browser history entries this app owns, and the only listener of `popstate` and `hashchange`.
//
// An entry is an `overlay` (the workout owns one, pushed on Start; each open sheet owns one) or a
// `route` (a place the page is at: the first entry, and any entry the person made by editing the
// hash or pressing Forward). The owner of an overlay pushes it and pops it when it ends, so Back
// never finds a leftover; an overlay that Back removes is published to its owner (`onPopped`), and
// owners never read the stack themselves. Switching tabs never pushes: it replaces the hash of the
// current entry (`replaceHash`).
//
// Every entry we create carries `{ navToken, navKind, navDepth }` in `history.state`; the depth is
// its position above the first entry. After a reload the browser keeps those marks, so the stack
// is rebuilt from where the page is (see `ensureBooted`) and a landing is classified by its depth.

export type EntryKind = 'overlay' | 'route'

interface Entry {
  token: number
  kind: EntryKind
  /** Position in the browser history; null while a push waits for one of our own pops. */
  depth: number | null
  /** Kept by the browser across a reload and not claimed yet (see `adoptEntry`). */
  restored?: boolean
  /** A full page (Preferences, Privacy): it outlives a sheet that closes in the same render. */
  page?: boolean
}

interface Mark {
  token: number
  kind: EntryKind
  depth: number
}

// Pops this module started: their `popstate` must not be taken for the person pressing Back.
const OWN_POP_WINDOW_MS = 1500

let stack: Entry[] = []
let booted = false
let nextToken = 1
let ownPops = 0
let ownUntil = 0
// Where each of our pops must land. `known` is false when the entry there is not on the stack (the
// page's own first entry after a reload), which may then carry no mark at all.
let expectedLandings: { depth: number; known: boolean }[] = []
// Entries whose `pushState` waits for one of our own pops to land (see `pushEntry`).
let deferred: { entry: Entry; state: Record<string, unknown> }[] = []
let deferTimer: ReturnType<typeof setTimeout> | null = null
// The route (the hash) the page is on. Sheets and the workout have entries of their own with the
// same address; when one of them goes, the page keeps this route, so a route chosen while a sheet
// was open (Settings, Privacy) is not lost with the entry that carried it.
let currentRoute = ''
const poppedListeners = new Map<number, Set<() => void>>()
const routeListeners = new Set<() => void>()

const stamp = (state: unknown, entry: Entry): Record<string, unknown> => ({
  ...(typeof state === 'object' && state !== null ? state : {}),
  navToken: entry.token,
  navKind: entry.kind,
  navDepth: entry.depth,
})

const readMark = (state: unknown): Mark | null => {
  if (typeof state !== 'object' || state === null) return null
  const { navToken, navKind, navDepth } = state as Record<string, unknown>
  if (
    typeof navToken === 'number' &&
    (navKind === 'overlay' || navKind === 'route') &&
    typeof navDepth === 'number'
  ) {
    return { token: navToken, kind: navKind, depth: navDepth }
  }
  return null
}

const pushedTop = (): Entry | undefined => {
  for (let i = stack.length - 1; i >= 0; i--) {
    const e = stack[i]
    if (e && e.depth !== null) return e
  }
  return undefined
}

/**
 * Work out the stack from the entry the page is on. A fresh page marks its first entry as a route.
 * After a reload the marks survive: a kept workout entry waits to be claimed (`adoptEntry`), and a
 * sheet entry, whose sheet no longer exists, is turned into a plain route entry so nothing owns it.
 */
const ensureBooted = (): void => {
  if (booted) return
  booted = true
  currentRoute = location.hash
  const state: unknown = history.state
  const mark = readMark(state)
  const legacyWorkout =
    !mark &&
    typeof state === 'object' &&
    state !== null &&
    (state as { workoutActive?: unknown }).workoutActive === true
  nextToken = Math.max(nextToken, Date.now(), (mark?.token ?? 0) + 1)
  const workoutKept =
    (mark?.kind === 'overlay' && (state as { workoutActive?: unknown }).workoutActive === true) ||
    legacyWorkout
  if (workoutKept) {
    const entry: Entry = {
      token: nextToken++,
      kind: 'overlay',
      depth: mark?.depth ?? 1,
      restored: true,
    }
    stack = [entry]
    history.replaceState(stamp(state, entry), '')
    return
  }
  const entry: Entry = {
    token: mark?.token ?? nextToken++,
    kind: 'route',
    depth: mark?.depth ?? 0,
  }
  stack = [entry]
  // A first entry, a route we kept, or a sheet entry left by a reload (now neutral).
  history.replaceState(stamp(mark?.kind === 'overlay' ? {} : state, entry), '')
}

const flushDeferred = (): void => {
  if (deferTimer !== null) clearTimeout(deferTimer)
  deferTimer = null
  const pending = deferred
  deferred = []
  for (const { entry, state } of pending) {
    if (stack.includes(entry)) commit(entry, state)
  }
}

const commit = (entry: Entry, state: Record<string, unknown>): void => {
  // Above the entry the page is really on (a pop of ours that never landed leaves it higher).
  entry.depth = (readMark(history.state)?.depth ?? pushedTop()?.depth ?? 0) + 1
  history.pushState(stamp(state, entry), '')
}

const startOwnPop = (landing: { depth: number; known: boolean }, count: number): void => {
  expectedLandings.push(landing)
  ownPops += 1
  ownUntil = Date.now() + OWN_POP_WINDOW_MS
  history.go(-count)
}

/**
 * Push one entry and return its token. While one of our own pops is still on its way
 * (`history.go` is asynchronous and a browser resolves its target when it runs), the push waits for
 * it: a push now would be popped instead of the entry that was meant to go. The token counts at
 * once.
 */
export const pushEntry = (state: Record<string, true>, kind: EntryKind = 'overlay'): number => {
  ensureBooted()
  const entry: Entry = { token: nextToken++, kind, depth: null }
  if (state.page === true) entry.page = true
  stack.push(entry)
  if (ownPops > 0 && Date.now() <= ownUntil) {
    deferred.push({ entry, state })
    deferTimer ??= setTimeout(flushDeferred, OWN_POP_WINDOW_MS)
  } else {
    commit(entry, state)
  }
  return entry.token
}

/**
 * Take over the workout entry the browser kept across a reload, so a reload with a workout running
 * leaves one entry, not two. Without one, push a new entry.
 */
export const adoptEntry = (): number => {
  ensureBooted()
  const top = pushedTop()
  if (top?.restored && top.kind === 'overlay') {
    top.restored = false
    return top.token
  }
  return pushEntry({ workoutActive: true })
}

export const hasEntry = (token: number): boolean => {
  ensureBooted()
  return stack.some((e) => e.token === token)
}

/** Run `cb` when Back or Forward removes this entry (never when its owner releases it). */
export const onPopped = (token: number, cb: () => void): (() => void) => {
  let set = poppedListeners.get(token)
  if (!set) {
    set = new Set()
    poppedListeners.set(token, set)
  }
  set.add(cb)
  return () => {
    set.delete(cb)
    if (set.size === 0 && poppedListeners.get(token) === set) poppedListeners.delete(token)
  }
}

/** Pop the entry and everything pushed after it. */
export const releaseEntry = (token: number): void => {
  ensureBooted()
  const index = stack.findIndex((e) => e.token === token)
  if (index < 0) return
  const tail = stack.slice(index)
  // A page opened in the same render as the sheet that is closing (Settings -> Privacy) pushed its
  // entry above the sheet's, and the sheet's release would pop it too. The page keeps its place:
  // it goes back on the stack and is pushed again once the pops have landed.
  const survivors = tail.slice(1).filter((e) => e.page === true)
  const dropped = tail.filter((e) => !survivors.includes(e))
  stack.length = index
  for (const e of dropped) poppedListeners.delete(e.token)
  const pushed = tail.filter((e) => e.depth !== null)
  const first = pushed[0]
  const repush = (): void => {
    for (const e of survivors) {
      const wasPushed = e.depth !== null
      e.depth = null
      stack.push(e)
      if (wasPushed || deferred.some((d) => d.entry === e)) {
        deferred = deferred.filter((d) => d.entry !== e)
        deferred.push({ entry: e, state: { page: true } })
      }
    }
    if (survivors.length > 0) deferTimer ??= setTimeout(flushDeferred, OWN_POP_WINDOW_MS)
  }
  if (!first || first.depth === null) {
    repush()
    return
  }
  const landingDepth = Math.max(0, first.depth - 1)
  // The entry below the first one was never ours (the page's first entry after a reload).
  const known = stack.some((e) => e.depth === landingDepth)
  if (!known && stack.length === 0) {
    stack.push({ token: nextToken++, kind: 'route', depth: landingDepth })
  }
  startOwnPop({ depth: landingDepth, known }, pushed.length)
  repush()
}

// Step back off an entry nobody owns (Forward onto a sheet that is gone, a stale entry below).
const bounce = (from: number): void => {
  startOwnPop({ depth: from - 1, known: stack.some((e) => e.depth === from - 1) }, 1)
}

const publishPopped = (removed: Entry[]): void => {
  for (const e of removed.slice().reverse()) {
    if (e.kind !== 'overlay') continue
    const listeners = poppedListeners.get(e.token)
    poppedListeners.delete(e.token)
    if (listeners) for (const cb of [...listeners]) cb()
  }
}

const notifyRoute = (): void => {
  for (const cb of [...routeListeners]) cb()
}

/** Put the page's route back on the entry it landed on, when that entry carries an older one. */
const syncRoute = (): void => {
  if (location.hash !== currentRoute) history.replaceState(history.state, '', currentRoute)
}

// The person (or the browser) moved to the entry now in `history.state`.
const follow = (): void => {
  const mark = readMark(history.state)
  const top = pushedTop()
  const bottom = stack[0]
  if (!bottom) return
  if (!mark) {
    if (bottom.depth !== null && bottom.depth > 0) {
      // Below everything we know after a reload: the page's own first entry. All of ours are gone.
      const removed = stack
      const base: Entry = { token: nextToken++, kind: 'route', depth: 0 }
      stack = [base]
      history.replaceState(stamp(history.state, base), '')
      currentRoute = location.hash
      publishPopped(removed)
      return
    }
    // A hand-edited hash or an outside link added an entry above ours: it is a route, and nothing
    // that is open closes.
    const entry: Entry = { token: nextToken++, kind: 'route', depth: (top?.depth ?? 0) + 1 }
    stack.push(entry)
    history.replaceState(stamp(history.state, entry), '')
    currentRoute = location.hash
    return
  }
  if (top && top.depth !== null && mark.depth > top.depth) {
    if (mark.kind === 'route') {
      // Forward onto a route (or a hash entry): it is where the page is now.
      stack.push({ token: mark.token, kind: 'route', depth: mark.depth })
      currentRoute = location.hash
    } else {
      bounce(mark.depth)
    }
    return
  }
  // At or below the top: everything above the landing is gone.
  const removed = stack.filter((e) => e.depth !== null && e.depth > mark.depth)
  stack = stack.filter((e) => !removed.includes(e))
  // Only overlays gone: the page stays on its route. A route entry gone: the address is the route.
  if (removed.some((e) => e.kind === 'route') || !stack.some((e) => e.depth === mark.depth)) {
    currentRoute = location.hash
  } else {
    syncRoute()
  }
  if (!stack.some((e) => e.depth === mark.depth)) {
    // An entry below the ones we knew. A sheet or workout from before a reload has no owner.
    const below: Entry = { token: mark.token, kind: 'route', depth: mark.depth }
    stack.unshift(below)
    if (mark.kind === 'overlay') {
      history.replaceState(stamp({}, below), '')
      publishPopped(removed)
      bounce(mark.depth)
      return
    }
  }
  publishPopped(removed)
}

const onHistoryEvent = (isPop: boolean): void => {
  ensureBooted()
  const ours = ownPops > 0 && Date.now() <= ownUntil
  if (isPop && ours) {
    const expected = expectedLandings[0]
    const mark = readMark(history.state)
    if (expected && (mark ? mark.depth === expected.depth : !expected.known)) {
      ownPops -= 1
      expectedLandings.shift()
      if (!mark) {
        const e = stack.find((x) => x.depth === expected.depth)
        if (e) history.replaceState(stamp(history.state, e), '')
      } else if (ownPops === 0 && mark.kind === 'overlay' && !hasEntry(mark.token)) {
        // Landed on an entry nobody owns: keep going down.
        bounce(mark.depth)
      }
      if (ownPops === 0) {
        syncRoute()
        flushDeferred()
      }
      notifyRoute()
      return
    }
  }
  if (!isPop && ours) {
    // `hashchange` of one of our own pops: the popstate before it has done the work.
    notifyRoute()
    return
  }
  if (isPop) {
    ownPops = 0
    expectedLandings = []
  }
  follow()
  flushDeferred()
  notifyRoute()
}

// Registered when the module loads, before any component can add one of its own.
window.addEventListener('popstate', () => onHistoryEvent(true))
window.addEventListener('hashchange', () => onHistoryEvent(false))
ensureBooted()

// Routes: the hash of the current entry. Changing it replaces the entry, so history never grows.

/** Replace the current entry's hash and tell the route subscribers. */
export const replaceHash = (hash: string): void => {
  ensureBooted()
  history.replaceState(history.state, '', hash)
  currentRoute = hash
  notifyRoute()
}

/** Run `cb` whenever the hash may have changed (Back, Forward, an edited address, `replaceHash`). */
export const subscribeRoute = (cb: () => void): (() => void) => {
  routeListeners.add(cb)
  return () => {
    routeListeners.delete(cb)
  }
}

/** Tests only: forget every entry, so the next call reads the history again. */
export const resetEntries = (): void => {
  stack = []
  booted = false
  ownPops = 0
  ownUntil = 0
  expectedLandings = []
  deferred = []
  poppedListeners.clear()
  if (deferTimer !== null) clearTimeout(deferTimer)
  deferTimer = null
}

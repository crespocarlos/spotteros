// The one place the app records a failure it does not show to the person: a browser feature that
// refuses (vibration, wake lock, audio), a stored value that no longer parses, a promise nobody
// awaited. It replaces the bare `catch {}` blocks, so a swallowed error leaves a trace.
//
// `warn` is the browser console, once per scope and message start (a failure in a loop must not flood it,
// while a different failure under a shared scope such as `error` or `reject` still shows). `error` is
// `warn` plus an error report: the browser entry registers a reporter that loads `clientOps` (a lazy chunk), which
// sends nothing while signed out, never throws and never waits for anything. This module is in the
// entry and must stay tiny and free of browser-only code, because `data.ts` uses it under Node.

const seen = new Set<string>()
let reporter: ((scope: string, error: unknown) => void) | null = null

/** The browser entry registers how a reported error leaves the page (main.tsx); tests and Node have none. */
export const setErrorReporter = (fn: ((scope: string, error: unknown) => void) | null): void => {
  reporter = fn
}

const startOf = (error: unknown): string => {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return text.slice(0, 80)
}

const warn = (scope: string, error?: unknown): void => {
  const key = `${scope}\u0000${startOf(error)}`
  if (seen.has(key)) return
  seen.add(key)
  console.warn(`[${scope}]`, error)
}

export const logger = {
  /** An expected, harmless failure: logged once per scope. */
  warn,
  /** A defect worth knowing about: logged, then reported when a reporter is registered. */
  error: (scope: string, error?: unknown): void => {
    warn(scope, error)
    reporter?.(scope, error)
  },
}

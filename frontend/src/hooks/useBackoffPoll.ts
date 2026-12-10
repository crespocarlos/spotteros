import { useEffect, useRef } from 'preact/hooks'

export const POLL_START_MS = 5_000
const POLL_FACTOR = 1.5
export const POLL_MAX_MS = 60_000
/** The wait varies by up to this share either way, so many open screens do not ask together. */
const POLL_JITTER = 0.2

/** The wait before poll number `attempt` (0 first): 5 s, then x1.5 each time, never above 60 s. */
export const pollDelay = (attempt: number, random: number = Math.random()): number => {
  const base = Math.min(POLL_START_MS * POLL_FACTOR ** attempt, POLL_MAX_MS)
  return Math.min(POLL_MAX_MS, Math.round(base * (1 + POLL_JITTER * (2 * random - 1))))
}

/**
 * Calls `callback` again and again with growing waits while `enabled`. It does nothing while the
 * document is hidden and asks once as soon as it is visible again; it stops when the component goes.
 */
export const useBackoffPoll = (callback: () => void, enabled = true): void => {
  const latest = useRef(callback)
  latest.current = callback
  useEffect(() => {
    if (!enabled) return
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const schedule = (): void => {
      timer = setTimeout(tick, pollDelay(attempt))
    }
    const tick = (): void => {
      if (document.hidden) return
      latest.current()
      attempt += 1
      schedule()
    }
    const onVisibility = (): void => {
      clearTimeout(timer)
      if (!document.hidden) tick()
    }
    document.addEventListener('visibilitychange', onVisibility)
    if (!document.hidden) schedule()
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      clearTimeout(timer)
    }
  }, [enabled])
}

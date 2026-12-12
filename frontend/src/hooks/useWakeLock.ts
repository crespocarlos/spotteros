import { useEffect, useRef } from 'preact/hooks'
import { logger } from '../logger'

const release = (sentinel: WakeLockSentinel | null | undefined): void => {
  try {
    void Promise.resolve(sentinel?.release()).catch((error: unknown) => logger.warn('wake', error))
  } catch (error) {
    logger.warn('wake', error)
    /* already released */
  }
}

/**
 * Keeps the screen awake while `active`. The browser drops the lock whenever the page is hidden
 * (lock screen, app switch), so it is requested again on `visibilitychange` once the page is
 * visible; it is released when `active` turns false. One request is in flight at a time, so two
 * quick `visibilitychange` events never leave a first sentinel unreleased.
 */
export const useWakeLock = (active: boolean): void => {
  const sentinelRef = useRef<WakeLockSentinel | null>(null)
  const inflightRef = useRef<Promise<void> | null>(null)

  useEffect(() => {
    if (!active) return
    let stopped = false
    const request = (): Promise<void> => {
      if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') {
        return Promise.resolve()
      }
      const held = sentinelRef.current
      if (held && !held.released) return Promise.resolve()
      if (inflightRef.current) return inflightRef.current
      const pending = (async (): Promise<void> => {
        try {
          const sentinel = await navigator.wakeLock.request('screen')
          if (stopped) release(sentinel)
          else sentinelRef.current = sentinel
        } catch (error) {
          logger.warn('wake', error)
          /* the browser denied it or does not support it */
        } finally {
          // After cleanup the ref belongs to a newer effect (or nobody): leave it alone.
          if (!stopped) inflightRef.current = null
        }
      })()
      inflightRef.current = pending
      return pending
    }
    void request()
    const onVisible = (): void => void request()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      stopped = true
      inflightRef.current = null
      document.removeEventListener('visibilitychange', onVisible)
      const held = sentinelRef.current
      sentinelRef.current = null
      release(held)
    }
  }, [active])
}

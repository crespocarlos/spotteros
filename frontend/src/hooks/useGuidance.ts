import { useEffect, useState } from 'preact/hooks'
import { data } from '../data'
import { logger } from '../logger'
import type { Exercise, Guidance, GuidanceMap } from '../types'
import { exerciseKeys, exerciseKeysNow } from '../utils/exerciseKeys'

export interface GuidanceState {
  /** The guidance of this exercise, or undefined when there is none (yet). */
  guidance: Guidance | undefined
  /** Every exercise the device knows guidance for: which alternatives can be opened. */
  all: GuidanceMap
  /** Still asking, with nothing for this exercise on the device yet: the sheet shows a placeholder. */
  loading: boolean
  /** Why there is no guidance once asking has ended: no connection yet, or the table has no text for it. */
  unavailable: 'offline' | 'missing' | null
}

/**
 * The guidance of one exercise. The copy on the device answers at once (read once, when the sheet
 * mounts); the table is asked once (one tiny query when the content version is unchanged), and a lost
 * connection keeps the copy. An exercise the table has no row for stays `undefined`: the sheet falls
 * back to its cues.
 *
 * Best-effort on purpose: a failed load is not routed through `handleFailure`. The how-to is an aid
 * on top of the plan; a signed-out or removed session is acted on by the loads the app already makes
 * (plan, sessions, enrollment), and this sheet only says what it could not show.
 */
export const useGuidance = (exercise: Exercise): GuidanceState => {
  const [state, setState] = useState<{ all: GuidanceMap; loading: boolean; failed: boolean }>(
    () => ({ all: data.readCachedGuidance()?.items ?? {}, loading: true, failed: false }),
  )
  // The key of the exercise on show; one that needs the generated id map waits for it (never the previous exercise's).
  const [resolved, setResolved] = useState<{ exercise: Exercise; key: string | null } | null>(null)
  const key =
    exerciseKeysNow([exercise])?.[0] ?? (resolved?.exercise === exercise ? resolved.key : null)
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const keys = await exerciseKeys([exercise])
        if (!cancelled) setResolved({ exercise, key: keys[0] ?? null })
        const res = await data.loadGuidance()
        if (!cancelled) {
          setState((s) => ({
            all: res.ok ? res.data.items : s.all,
            loading: false,
            failed: !res.ok,
          }))
        }
      } catch (error) {
        logger.warn('guide', error)
        if (!cancelled) setState((s) => ({ ...s, loading: false, failed: true }))
      }
    })()
    return () => {
      cancelled = true
    }
  }, [exercise])
  const guidance = key ? state.all[key] : undefined
  const waiting = state.loading || (key === null && resolved?.exercise !== exercise)
  return {
    guidance,
    all: state.all,
    loading: guidance === undefined && waiting,
    unavailable: guidance !== undefined || waiting ? null : state.failed ? 'offline' : 'missing',
  }
}

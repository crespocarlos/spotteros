import { useEffect, useMemo, useState } from 'preact/hooks'
import { data } from '../data'
import { logger } from '../logger'
import type { Exercise, LastSets, SetRow } from '../types'
import { localDate } from '../utils/dates'
import { exerciseKeys } from '../utils/exerciseKeys'
import { afterDeload } from '../utils/progression'

/** Last time's workout of an exercise, and for one done just before this block its earlier sets. */
export interface ExerciseHistory extends LastSets {
  /** Set when last time fell in the previous block's lighter weeks (`afterDeload`): the sets before it. */
  earlier?: SetRow[]
}

/**
 * Last time's workout for each exercise of the workout (its sets and when it was logged), fetched once
 * when the workout starts. For an exercise last done in the two weeks before `blockFrom` its earlier sets
 * are fetched too, in the same wait, so the suggested weight can come back after a deload. A person with no
 * history, or no connection, gets nothing back: the rows then show the target alone. The result lines up
 * with `exercises` (undefined where an exercise has no history).
 */
export const useLastSets = (
  exercises: readonly Exercise[],
  active: boolean,
  blockFrom: string,
): (ExerciseHistory | undefined)[] => {
  const [loaded, setLoaded] = useState<{
    keys: string[]
    byKey: Record<string, ExerciseHistory>
  } | null>(null)
  useEffect(() => {
    if (!active) {
      setLoaded(null)
      return
    }
    let cancelled = false
    const run = async (): Promise<void> => {
      try {
        const keys = await exerciseKeys(exercises)
        const res = await data.loadLastSets(keys)
        if (!res.ok) return
        const byKey: Record<string, ExerciseHistory> = { ...res.data }
        const candidates = Object.keys(byKey).filter((k) =>
          afterDeload(localDate(byKey[k]?.logged_at ?? ''), blockFrom),
        )
        const recent = candidates.length > 0 ? await data.loadRecentSets(candidates) : null
        if (recent?.ok) {
          for (const k of candidates) {
            const last = byKey[k]
            if (last)
              byKey[k] = { ...last, earlier: recent.data.filter((s) => s.exercise_key === k) }
          }
        }
        if (!cancelled) setLoaded({ keys, byKey })
      } catch (error) {
        logger.warn('last', error)
        // No history to show: the target is enough.
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [active, exercises, blockFrom])
  return useMemo(
    () => exercises.map((_, i) => loaded?.byKey[loaded.keys[i] ?? '']),
    [exercises, loaded],
  )
}

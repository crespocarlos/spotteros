import { useEffect, useMemo, useState } from 'preact/hooks'
import { data } from '../data'
import { logger } from '../logger'
import type { Exercise, LastSets } from '../types'
import { exerciseKeys } from '../utils/exerciseKeys'

/**
 * Last time's workout for each exercise of the workout (its sets and when it was logged), fetched once
 * when the workout starts. A person with no history, or no connection, gets nothing back: the rows then
 * show the target alone. The result lines up with `exercises` (undefined where an exercise has no history).
 */
export const useLastSets = (
  exercises: readonly Exercise[],
  active: boolean,
): (LastSets | undefined)[] => {
  const [loaded, setLoaded] = useState<{
    keys: string[]
    byKey: Record<string, LastSets>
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
        if (!cancelled && res.ok) setLoaded({ keys, byKey: res.data })
      } catch (error) {
        logger.warn('last', error)
        // No history to show: the target is enough.
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [active, exercises])
  return useMemo(
    () => exercises.map((_, i) => loaded?.byKey[loaded.keys[i] ?? '']),
    [exercises, loaded],
  )
}

import type { ComponentType } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { PrMarkProps, RecordItem } from '../components/NewRecord'
import { logger } from '../logger'
import type { Exercise } from '../types'
import { exerciseKeys } from '../utils/exerciseKeys'

/** The chunk's `recordNames`, once a workout has loaded it. */
let names: ((items: readonly RecordItem[]) => string[]) | null = null

/**
 * The exercises whose sets set a personal record, against the earlier bests read at Start; none when they
 * were never read. Synchronous, so saving a workout never waits for the chunk.
 */
export const recordNamesNow = (items: readonly RecordItem[]): string[] => {
  try {
    return names?.(items) ?? []
  } catch (error) {
    logger.warn('records', error)
    return []
  }
}

/** What a row needs to mark a personal record: the earlier best and the marker (from the lazy chunk). */
export interface RowRecord {
  /** The best estimated one-rep max of every earlier workout, in kilograms. */
  previous: number
  Mark: ComponentType<PrMarkProps>
}

/**
 * The earlier best of each exercise of the workout, read once when it starts (`components/NewRecord`, a lazy
 * chunk). Lines up with `exercises`: undefined where it is unknown (not read yet, no connection) or where no
 * earlier set counts (this workout is the baseline). A failure only means no marker.
 */
export const useRecords = (
  exercises: readonly Exercise[],
  active: boolean,
): (RowRecord | undefined)[] => {
  const [loaded, setLoaded] = useState<{
    keys: string[]
    bests: Record<string, number | null>
    Mark: ComponentType<PrMarkProps>
  } | null>(null)
  useEffect(() => {
    if (!active) {
      setLoaded(null)
      return
    }
    let cancelled = false
    const run = async (): Promise<void> => {
      try {
        const [keys, chunk] = await Promise.all([
          exerciseKeys(exercises),
          import('../components/NewRecord'),
        ])
        names = chunk.recordNames
        const res = await chunk.loadRecords(keys)
        if (res.ok && !cancelled) setLoaded({ keys, bests: res.data, Mark: chunk.PrMark })
      } catch (error) {
        logger.warn('records', error)
        // No earlier bests: no marker.
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [active, exercises])
  return useMemo(
    () =>
      exercises.map((_, i) => {
        const previous = loaded?.bests[loaded.keys[i] ?? '']
        return loaded && typeof previous === 'number' ? { previous, Mark: loaded.Mark } : undefined
      }),
    [exercises, loaded],
  )
}

import type { ComponentType } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { PrMarkProps } from '../components/NewRecord'
import { logger } from '../logger'
import { type RecordItem, recordNames } from '../stats/records'
import type { Exercise } from '../types'
import { exerciseKeys } from '../utils/exerciseKeys'
import { recordsStore } from '../utils/recordsStore'

/** What a row needs to mark a personal record: its key in the store and the marker (from the lazy chunk). */
export interface RowRecord {
  exerciseKey: string
  Mark: ComponentType<PrMarkProps>
}

/**
 * The exercises whose sets set a personal record, against the earlier bests the workout under `storageKey`
 * read at Start (`recordsStore`); none when they were not read. Synchronous: saving never waits for a chunk.
 */
export const recordNamesNow = (storageKey: string, items: readonly RecordItem[]): string[] =>
  recordNames(items, (key) => recordsStore.get(storageKey, key))

/** The same exercise in a slot: a swap puts another one there. */
const sameExercise = (a: Exercise | undefined, b: Exercise | undefined): boolean =>
  a !== undefined && b !== undefined && a.id === b.id && a.name === b.name

/**
 * Reads the earlier best of each exercise of the workout when it starts, and again after a swap (`components/
 * NewRecord`, a lazy chunk), into `recordsStore`. Lines up with `exercises`: undefined where there is nothing
 * to mark against: not read yet, no connection, a slot swapped since the read, or no earlier set that counts
 * (this workout is the baseline). A failure only means no marker.
 */
export const useRecords = (
  exercises: readonly Exercise[],
  active: boolean,
  storageKey: string,
): (RowRecord | undefined)[] => {
  const [loaded, setLoaded] = useState<{
    exercises: readonly Exercise[]
    keys: string[]
    Mark: ComponentType<PrMarkProps>
  } | null>(null)
  useEffect(() => {
    // A new read (Start, a swap, another block): nothing is marked against the last one meanwhile.
    setLoaded(null)
    if (!active) return
    let cancelled = false
    const run = async (): Promise<void> => {
      try {
        const [keys, chunk] = await Promise.all([
          exerciseKeys(exercises),
          import('../components/NewRecord'),
        ])
        const res = await chunk.loadBests(keys)
        if (!res.ok || cancelled) return
        recordsStore.put(storageKey, res.data)
        setLoaded({ exercises, keys, Mark: chunk.PrMark })
      } catch (error) {
        logger.warn('records', error)
        // No earlier bests: no marker.
      }
    }
    void run()
    return () => {
      cancelled = true
    }
  }, [active, exercises, storageKey])
  return useMemo(
    () =>
      exercises.map((exercise, i) => {
        const key = loaded?.keys[i]
        if (!loaded || key === undefined || !sameExercise(exercise, loaded.exercises[i])) {
          return undefined
        }
        return typeof recordsStore.get(storageKey, key) === 'number'
          ? { exerciseKey: key, Mark: loaded.Mark }
          : undefined
      }),
    [exercises, loaded, storageKey],
  )
}

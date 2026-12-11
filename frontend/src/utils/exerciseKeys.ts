import { logger } from '../logger.ts'

// The key a logged set is stored under: the bank id the coach wrote on the exercise, or, for a block
// saved before the coach wrote ids, the id found by name in the generated map (bank names, aliases
// and legacy names). A name the map does not know keeps a key of its own (the normalized name), so
// history under it still lines up from one session to the next.

/** The same rule as `normalizeName` in scripts/exercises/validate.ts (the generated map is keyed by it). */
export const normalizeName = (name: string): string => name.toLowerCase().replace(/[^a-z0-9]/g, '')

let idsPromise: Promise<Record<string, string>> | null = null
let loadedIds: Record<string, string> | null = null

/** The generated map (normalized name to bank id), loaded on first use so it stays out of the entry chunk. */
export const loadIds = (): Promise<Record<string, string>> => {
  idsPromise ??= import('../generated/exercise-ids.json', { with: { type: 'json' } }).then((m) => {
    loadedIds = m.default as Record<string, string>
    return loadedIds
  })
  idsPromise.catch(() => {
    idsPromise = null
  })
  return idsPromise
}

export interface KeyedExercise {
  id?: string | null
  name: string
}

const keyOf = (e: KeyedExercise, ids: Record<string, string>): string =>
  e.id || ids[normalizeName(e.name)] || normalizeName(e.name)

/**
 * The keys right now, or null when the map is still to be loaded (see `exerciseKeys`): lets a
 * caller that must not wait (saving a workout) skip the await once the map has been loaded.
 */
export function exerciseKeysNow(exercises: readonly KeyedExercise[]): string[] | null {
  if (exercises.every((e) => e.id)) return exercises.map((e) => e.id ?? '')
  return loadedIds ? exercises.map((e) => keyOf(e, loadedIds ?? {})) : null
}

/** One key per exercise, in order. */
export async function exerciseKeys(exercises: readonly KeyedExercise[]): Promise<string[]> {
  const needMap = exercises.some((e) => !e.id)
  const ids = needMap ? await loadIds() : {}
  return exercises.map((e) => keyOf(e, ids))
}

/** The bank id of an exercise name (names, aliases, legacy names), or null when the map knows none. */
export const idForName = async (name: string): Promise<string | null> =>
  (await loadIds())[normalizeName(name)] ?? null

/** Load the generated map ahead of need (idle, online); never throws. */
export const preloadExerciseIds = async (): Promise<void> => {
  try {
    await loadIds()
  } catch (error) {
    logger.warn('ids', error)
    // Retried on the next use.
  }
}

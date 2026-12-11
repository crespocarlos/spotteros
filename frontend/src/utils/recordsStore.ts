// The earlier best of each exercise of the workout in progress (`useRecords` reads them when it starts): the one
// place the row's "PR" marker and the summary after Done compare against. Kept in memory only, for one workout
// (its `storageKey`); the workout's end (`endWorkoutFor`) and sign-out clear it.

type Listener = () => void

/** By exercise key: the best estimated one-rep max in kilograms, or null when no earlier set counts. */
type Bests = Readonly<Record<string, number | null>>

let held: { storageKey: string; bests: Bests } | null = null
const listeners = new Set<Listener>()

const notify = (): void => {
  for (const fn of listeners) fn()
}

export const recordsStore = {
  /** The bests read for this workout's keys; they replace whatever another workout left. */
  put(storageKey: string, bests: Bests): void {
    const kept = held?.storageKey === storageKey ? held.bests : {}
    held = { storageKey, bests: { ...kept, ...bests } }
    notify()
  },
  /** The earlier best of a key; undefined when it was not read for this workout. */
  get(storageKey: string, key: string): number | null | undefined {
    return held?.storageKey === storageKey ? held.bests[key] : undefined
  },
  subscribe(fn: Listener): () => void {
    listeners.add(fn)
    return () => {
      listeners.delete(fn)
    }
  },
  /** The workout under `storageKey` ended, or (no key) the person signed out. */
  clear(storageKey?: string): void {
    if (held === null || (storageKey !== undefined && held.storageKey !== storageKey)) return
    held = null
    notify()
  },
}

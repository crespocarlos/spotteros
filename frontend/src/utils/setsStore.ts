// The sets entered in the workout in progress, one small store for the whole screen. A row of sets
// subscribes to its own exercise (`subscribe(rowKey)`), so confirming a set re-renders only that
// exercise, not the card. The draft lives on the device under `${storageKey}::sets` until the
// workout is saved (a reload keeps it) and is removed with the other workout keys.
import { isRecord } from '../../../lib/util/record.ts'
import {
  clampReps,
  clampSeconds,
  clampWeight,
  packConfirmed,
  type SetEntry,
  type SetsRow,
} from './setEntries.ts'
import { readJson, removeKey, writeJson } from './storage.ts'

type Draft = Record<string, SetsRow>
type Listener = () => void

/** Where a block's set draft is stored. */
const setsStorageKey = (storageKey: string): string => `${storageKey}::sets`

const EMPTY: SetsRow = []

const toEntry = (raw: unknown): SetEntry | null => {
  if (!isRecord(raw)) return null
  const { weight, reps, seconds, weighted, done } = raw
  if (typeof weight !== 'number' || typeof reps !== 'number') return null
  return {
    weight: clampWeight(weight),
    reps: clampReps(reps),
    ...(typeof seconds === 'number' ? { seconds: clampSeconds(seconds) } : {}),
    ...(weighted === true ? { weighted: true } : {}),
    done: done === true,
  }
}

const isDraft = (value: unknown): value is Draft =>
  isRecord(value) && Object.values(value).every(Array.isArray)

/** Rows that are not an exercise's sets: the controls and the swipe record (see setActions.ts). */
const SIDE_ROW = /::(ctl|swp)$/

/**
 * Clean a draft read from the device. The sets of an exercise are a prefix 1..k: a hole (set k+1
 * confirmed, set k not) is closed by moving the confirmed sets to the front, never dropping one,
 * and the swipe record of such a row is forgotten (its positions no longer match).
 */
const sanitize = (raw: Draft): Draft => {
  const out: Draft = {}
  const packed = new Set<string>()
  for (const [key, row] of Object.entries(raw)) {
    const entries = (row as unknown[]).map(toEntry)
    if (SIDE_ROW.test(key)) {
      out[key] = entries
      continue
    }
    const clean = packConfirmed(entries)
    if (clean !== entries) packed.add(key)
    out[key] = clean
  }
  for (const key of packed) if (`${key}::swp` in out) out[`${key}::swp`] = []
  return out
}

let boundKey: string | null = null
let draft: Draft = {}
const listeners = new Map<string, Set<Listener>>()

const notify = (rowKey?: string): void => {
  if (rowKey !== undefined) for (const fn of listeners.get(rowKey) ?? []) fn()
  else for (const set of listeners.values()) for (const fn of set) fn()
}

export const setsStore = {
  /** Point the store at a block's draft (read once from the device; the same key does nothing). */
  bind(storageKey: string): void {
    if (boundKey === storageKey) return
    boundKey = storageKey
    const stored = readJson(setsStorageKey(storageKey), isDraft)
    draft = stored ? sanitize(stored) : {}
    notify()
  },
  get(rowKey: string): SetsRow {
    return draft[rowKey] ?? EMPTY
  },
  /** Replace one exercise's row with `fn(previous)`; entries `fn` leaves alone keep their identity. */
  update(rowKey: string, fn: (previous: SetsRow) => SetsRow): void {
    draft = { ...draft, [rowKey]: fn(draft[rowKey] ?? EMPTY) }
    if (boundKey !== null) writeJson(setsStorageKey(boundKey), draft)
    notify(rowKey)
  },
  subscribe(rowKey: string, fn: Listener): () => void {
    const set = listeners.get(rowKey) ?? new Set<Listener>()
    set.add(fn)
    listeners.set(rowKey, set)
    return () => {
      set.delete(fn)
    }
  },
  /** The workout ended: forget the draft on the device and in memory. */
  clear(storageKey: string): void {
    removeKey(setsStorageKey(storageKey))
    if (boundKey !== storageKey) return
    draft = {}
    notify()
  },
  /** Tests only: drop the binding so the next `bind` reads the device again. */
  reset(): void {
    boundKey = null
    draft = {}
    listeners.clear()
  },
}

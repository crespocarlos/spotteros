// Confirming sets, shared by the set circles and the swipe. A swipe (right to left) confirms every
// set not confirmed yet with the numbers in the controls and remembers which ones it confirmed
// (`swipeKey`, a one-entry-per-set row beside the sets, kept in the same draft); swiping back
// unconfirms exactly those and keeps the sets the person confirmed by hand. Sets are confirmed in
// order: nothing here can leave a hole (set k+1 confirmed while set k is not).
import type { LoggingKind } from '../types'
import { type Control, controlKey, entryFrom, type SetEntry, type SetsRow } from './setEntries.ts'
import { setsStore } from './setsStore.ts'

/** The draft key of the sets a swipe confirmed (a marker entry per such set). */
export const swipeKey = (rowKey: string): string => `${rowKey}::swp`

const MARK: SetEntry = { weight: 0, reps: 0, done: true }

/** Keep the controls' numbers in the draft the first time a set is confirmed (as the circles always did). */
const rememberControl = (rowKey: string, ctl: Control, entry: SetEntry): void =>
  setsStore.update(controlKey(rowKey), (prev) =>
    prev.length > 0 ? prev : [{ ...ctl, weight: entry.weight, done: false }],
  )

/** A set that an undo took out of the draft, with its numbers, so Undo can put it back as it was. */
export interface ClearedSet {
  index: number
  entry: SetEntry
}

/**
 * What a tap on a circle did. Sets are confirmed in order, so only the next one (the lowest not
 * confirmed) can be confirmed: a tap on a later one is `blocked` and names the circle to highlight.
 * A tap on a confirmed set takes it and every confirmed set after it back (`cleared`, in order).
 */
export type SetToggle =
  | { kind: 'blocked'; next: number }
  | { kind: 'confirmed' }
  | { kind: 'undone'; cleared: ClearedSet[] }

/** The lowest set not confirmed: the one a tap may confirm. */
const firstOpen = (row: SetsRow): number => {
  const i = row.findIndex((e) => e?.done !== true)
  return i < 0 ? row.length : i
}

/**
 * Confirm or undo one set by hand, keeping the confirmed sets a clean prefix 1..k. A hand tap takes
 * the sets it touches out of the swipe's record (a confirm ends the record; an undo drops the marks
 * from that set on), so the swipe back never leaves a gap either.
 */
export const toggleSet = (
  rowKey: string,
  index: number,
  kind: LoggingKind,
  ctl: Control,
): SetToggle => {
  const row = setsStore.get(rowKey)
  if (row[index]?.done === true) {
    const cleared = row.flatMap((e, i) => (i >= index && e?.done ? [{ index: i, entry: e }] : []))
    setsStore.update(swipeKey(rowKey), (prev) =>
      prev.some((e, i) => i >= index && e) ? prev.map((e, i) => (i >= index ? null : e)) : prev,
    )
    setsStore.update(rowKey, (prev) => prev.map((e, i) => (i >= index ? null : e)))
    return { kind: 'undone', cleared }
  }
  const next = firstOpen(row)
  if (index > next) return { kind: 'blocked', next }
  const entry = entryFrom(kind, ctl)
  rememberControl(rowKey, ctl, entry)
  setsStore.update(swipeKey(rowKey), (prev) => (prev.length > 0 ? [] : prev))
  setsStore.update(rowKey, (prev) => {
    const out = [...prev]
    while (out.length <= next) out.push(null)
    out[next] = entry
    return out
  })
  return { kind: 'confirmed' }
}

/**
 * Put back the sets an undo cleared, with their original numbers. Only while nothing was confirmed
 * since (the confirmed sets still end just before the first cleared one): otherwise it does nothing.
 */
export const restoreSets = (rowKey: string, cleared: readonly ClearedSet[]): boolean => {
  const first = cleared[0]
  if (!first) return false
  const row = setsStore.get(rowKey)
  if (firstOpen(row) !== first.index) return false
  setsStore.update(rowKey, (prev) => {
    const out = [...prev]
    while (out.length <= (cleared[cleared.length - 1]?.index ?? 0)) out.push(null)
    for (const { index, entry } of cleared) out[index] = entry
    return out
  })
  return true
}

/** The swipe that completes an exercise: confirm every set not yet confirmed. Returns the indexes it confirmed. */
export const swipeConfirm = (
  rowKey: string,
  count: number,
  kind: LoggingKind,
  ctl: Control,
): number[] => {
  const row: SetsRow = setsStore.get(rowKey)
  const todo = Array.from({ length: count }, (_, i) => i).filter((i) => row[i]?.done !== true)
  if (todo.length === 0) return []
  const entry = entryFrom(kind, ctl)
  rememberControl(rowKey, ctl, entry)
  setsStore.update(rowKey, (prev) => {
    const next = [...prev]
    while (next.length < count) next.push(null)
    for (const i of todo) next[i] = entry
    return next
  })
  setsStore.update(swipeKey(rowKey), (prev) => {
    const next = [...prev]
    while (next.length < count) next.push(null)
    for (const i of todo) next[i] = MARK
    return next
  })
  return todo
}

/** The swipe back: unconfirm the sets the swipe confirmed (still confirmed), keep the others. Returns their indexes. */
export const swipeUndo = (rowKey: string): number[] => {
  const marks = setsStore.get(swipeKey(rowKey))
  const row = setsStore.get(rowKey)
  const undone = marks.flatMap((m, i) => (m && row[i]?.done === true ? [i] : []))
  if (undone.length > 0) {
    setsStore.update(rowKey, (prev) => prev.map((e, i) => (undone.includes(i) ? null : e)))
  }
  setsStore.update(swipeKey(rowKey), () => [])
  return undone
}

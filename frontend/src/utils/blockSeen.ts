// Which blocks the person has been told about, so the "new block" banner shows once per block. The
// list is kept on the device with the rest of the person's local data (it is cleared on sign-out).
import { readJson, writeJson } from './storage'

const KEY = 'spotter_blocks_seen'
const isStrings = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string')

const read = (): string[] | null => readJson(KEY, isStrings)

/**
 * True when `title` is a block the person has not been told about and is not their first one on
 * this device (a first open just records the block: there is nothing "new" about it).
 */
export const isNewBlock = (title: string): boolean => {
  const seen = read()
  if (seen === null) {
    writeJson(KEY, [title])
    return false
  }
  return !seen.includes(title)
}

export const markBlockSeen = (title: string): void => {
  const seen = read() ?? []
  if (!seen.includes(title)) writeJson(KEY, [...seen, title].slice(-20))
}

const SWIPE_HINT_KEY = 'spotter_swipe_hint_seen'

/** The one-time swipe hint: true the first time it is asked for, false ever after. */
export const takeSwipeHint = (): boolean => {
  const seen = readJson(SWIPE_HINT_KEY, (v): v is true => v === true)
  if (seen) return false
  writeJson(SWIPE_HINT_KEY, true)
  return true
}

const CHANGES_KEY = 'spotter_changes_seen'

/** True once the person dismissed the "what changed" card of this block. */
export const changesSeen = (title: string): boolean =>
  (readJson(CHANGES_KEY, isStrings) ?? []).includes(title)

export const markChangesSeen = (title: string): void => {
  const seen = readJson(CHANGES_KEY, isStrings) ?? []
  if (!seen.includes(title)) writeJson(CHANGES_KEY, [...seen, title].slice(-20))
}

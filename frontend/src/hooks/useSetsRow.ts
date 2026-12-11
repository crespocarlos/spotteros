import { useEffect, useState } from 'preact/hooks'
import type { Exercise, LoggingKind, SetRow } from '../types'
import type { LoadSuggestion } from '../utils/progression'
import {
  type Control,
  controlDefault,
  controlKey,
  effectiveKind,
  type SetEntry,
  type SetsRow,
} from '../utils/setEntries'
import { setsStore } from '../utils/setsStore'

/** One exercise's sets from the draft store; re-renders only when that exercise changes. */
export const useSetsRow = (storageKey: string, rowKey: string): SetsRow => {
  setsStore.bind(storageKey)
  const [row, setRow] = useState<SetsRow>(() => setsStore.get(rowKey))
  useEffect(() => {
    setRow(setsStore.get(rowKey))
    return setsStore.subscribe(rowKey, () => setRow(setsStore.get(rowKey)))
  }, [storageKey, rowKey])
  return row
}

/**
 * How an exercise is logged and what its controls hold: what the person set (kept in the draft),
 * else what last time and the suggested weight give. Only sets not yet confirmed read them.
 */
export const useControl = (
  storageKey: string,
  rowKey: string,
  exercise: Exercise,
  last: readonly SetRow[] | undefined,
  suggestion?: LoadSuggestion,
): { kind: LoggingKind; ctl: Control } =>
  resolveControl(useSetsRow(storageKey, controlKey(rowKey))[0], exercise, last, suggestion)

/** The same without a hook, from the entry the draft holds (or none): for code that runs on an event. */
export const resolveControl = (
  stored: SetEntry | null | undefined,
  exercise: Exercise,
  last: readonly SetRow[] | undefined,
  suggestion?: LoadSuggestion,
): { kind: LoggingKind; ctl: Control } => {
  const kind = effectiveKind(exercise, last)
  const fallback = controlDefault(exercise, last, kind, suggestion)
  const ctl: Control = stored
    ? {
        weight: stored.weight,
        reps: stored.reps,
        seconds: stored.seconds ?? fallback.seconds,
        weighted: stored.weighted ?? fallback.weighted,
      }
    : fallback
  return { kind, ctl }
}

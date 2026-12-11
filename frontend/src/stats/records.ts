// What a personal record is, in one place: the Progress charts (`exerciseProgress`) and the workout's
// "PR" marker both read it. A set counts when it carries weight (above 0 kg) and 1 to 12 reps; its value is
// the estimated one-rep max (Epley), to 0.1 kg. A record beats every earlier value; an equal one is not a
// record, and the first value of an exercise is the baseline, not a record.
import type { SetRow } from '../types.ts'
import type { SetsRow } from '../utils/setEntries.ts'

/** What the definition reads of a set: kilograms as stored, and reps (null for a timed set). */
export type CountedSet = Pick<SetRow, 'weight_kg' | 'reps'>

/** Epley's estimate is only trusted up to this many reps; a longer set says more about endurance. */
export const E1RM_MAX_REPS = 12

/** Epley's estimate: `weight × (1 + reps / 30)`, and the weight itself for a single. */
export const epley = (weightKg: number, reps: number): number =>
  reps <= 1 ? weightKg : weightKg * (1 + reps / 30)

const round1 = (n: number): number => Math.round(n * 10) / 10

/** The estimated one-rep max of a set that counts, in kilograms to 0.1; null for one that does not. */
export const countedE1rm = (s: CountedSet): number | null =>
  s.weight_kg <= 0 || s.reps === null || s.reps < 1 || s.reps > E1RM_MAX_REPS
    ? null
    : round1(epley(s.weight_kg, s.reps))

/** The best estimated one-rep max of these sets; null when none counts. */
export const bestE1rm = (sets: readonly CountedSet[]): number | null => {
  let best: number | null = null
  for (const s of sets) {
    const v = countedE1rm(s)
    if (v !== null && (best === null || v > best)) best = v
  }
  return best
}

/**
 * The value of a new record set by `sets` (one workout's confirmed sets of one exercise) over `previous`
 * (the best of every earlier workout, `bestE1rm`); null when they set none. No earlier value (`previous`
 * null): the workout is the baseline, not a record.
 */
export const newRecord = (sets: readonly CountedSet[], previous: number | null): number | null => {
  if (previous === null) return null
  const best = bestE1rm(sets)
  return best !== null && best > previous ? best : null
}

/** The confirmed sets of a drafted row, as the definition reads them (a timed set has no reps). */
export const confirmedSets = (row: SetsRow): CountedSet[] =>
  row.flatMap((e) =>
    e?.done && e.seconds === undefined ? [{ weight_kg: e.weight, reps: e.reps }] : [],
  )

/** One exercise of the workout and its drafted sets, for the line after Done. */
export interface RecordItem {
  key: string
  name: string
  row: SetsRow
}

/**
 * The exercises whose confirmed sets set a record over `previous(key)` (undefined: not known), by name, once
 * each; an exercise listed twice in the workout counts its sets together.
 */
export const recordNames = (
  items: readonly RecordItem[],
  previous: (key: string) => number | null | undefined,
): string[] => {
  const rows = new Map<string, { name: string; row: SetsRow }>()
  for (const { key, name, row } of items) {
    const seen = rows.get(key)
    rows.set(key, { name: seen?.name ?? name, row: [...(seen?.row ?? []), ...row] })
  }
  return [...rows].flatMap(([key, { name, row }]) =>
    newRecord(confirmedSets(row), previous(key) ?? null) === null ? [] : [name],
  )
}

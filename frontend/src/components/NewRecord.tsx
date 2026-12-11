// Personal records during a workout: the earlier best of each exercise (read once when the workout starts,
// `useRecords`), the "PR" marker of a row whose confirmed sets beat it, and the names for the line after Done.
// A lazy chunk: the entry only holds the hook that loads it. With no connection there are no earlier bests,
// so nothing is marked.
import type { JSX } from 'preact'
import { NEW_PR, PR_MARK } from '../constants/copy'
import type { Result } from '../data'
import { useSetsRow } from '../hooks/useSetsRow'
import { useWeightUnit } from '../hooks/useWeightUnit'
import { recordsApi } from '../recordsApi'
import { newRecord } from '../stats/records'
import type { SetsRow } from '../utils/setEntries'
import { formatWeight } from '../utils/units'

export interface PrMarkProps {
  storageKey: string
  rowKey: string
  /** The best estimated one-rep max of every earlier workout, in kilograms. */
  previous: number
}

/** One exercise of the workout and its drafted sets, for the line after Done. */
export interface RecordItem {
  key: string
  name: string
  row: SetsRow
}

/** The earlier bests read for the workout in progress, by exercise key (null: no earlier set counts). */
const held = new Map<string, number | null>()

const confirmed = (row: SetsRow): { weight_kg: number; reps: number | null }[] =>
  row.flatMap((e) =>
    e?.done && e.seconds === undefined ? [{ weight_kg: e.weight, reps: e.reps }] : [],
  )

/** Read the earlier bests of these keys and keep them for `recordNames`; after a failure they stay unknown. */
export const loadRecords = async (
  keys: readonly string[],
): Promise<Result<Record<string, number | null>>> => {
  for (const key of keys) held.delete(key)
  const res = await recordsApi.loadBests(keys)
  if (res.ok) for (const [key, best] of Object.entries(res.data)) held.set(key, best)
  return res
}

/** The exercises whose confirmed sets set a record, by name, once each: the line after Done. */
export const recordNames = (items: readonly RecordItem[]): string[] => {
  const rows = new Map<string, { name: string; row: SetsRow }>()
  for (const { key, name, row } of items) {
    const seen = rows.get(key)
    rows.set(key, { name: seen?.name ?? name, row: [...(seen?.row ?? []), ...row] })
  }
  return [...rows].flatMap(([key, { name, row }]) =>
    newRecord(confirmed(row), held.get(key) ?? null) === null ? [] : [name],
  )
}

/**
 * "★ PR" on the row once its confirmed sets beat every earlier workout, with the estimate for a screen
 * reader. Calm: a caption, no motion. The first workout of an exercise is its baseline, not a record.
 */
export const PrMark = ({ storageKey, rowKey, previous }: PrMarkProps): JSX.Element | null => {
  const row = useSetsRow(storageKey, rowKey)
  const unit = useWeightUnit()
  const value = newRecord(confirmed(row), previous)
  if (value === null) return null
  return (
    <span
      role="img"
      aria-label={`${NEW_PR}: about ${formatWeight(value, unit)} for one rep`}
      data-pr
      class="whitespace-nowrap font-semibold text-success-soft"
    >
      ★ {PR_MARK}
    </span>
  )
}

// Personal records during a workout: the read of the earlier bests (`recordsApi`, run by `useRecords` when the
// workout starts) and the "PR" marker of a row whose confirmed sets beat them. A lazy chunk: the entry holds the
// hook and the store (`utils/recordsStore.ts`). With no connection there are no earlier bests: nothing is marked.
import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { useSetsRow } from '../hooks/useSetsRow'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as common from '../i18n/en/common'
import * as workout from '../i18n/en/workout'
import { recordsApi } from '../recordsApi'
import { confirmedSets, newRecord } from '../stats/records'
import { recordsStore } from '../utils/recordsStore'
import { formatWeight } from '../utils/units'

export interface PrMarkProps {
  storageKey: string
  rowKey: string
  /** The exercise's key: what its earlier best is held under. */
  exerciseKey: string
}

export const loadBests = recordsApi.loadBests

/** The earlier best of a key in the store, kept current. */
const usePrevious = (storageKey: string, key: string): number | null => {
  const read = (): number | null => recordsStore.get(storageKey, key) ?? null
  const [previous, setPrevious] = useState(read)
  useEffect(() => {
    setPrevious(read())
    return recordsStore.subscribe(() => setPrevious(read()))
  }, [storageKey, key])
  return previous
}

/**
 * "★ PR" on the row once its confirmed sets beat every earlier workout, with the estimate for a screen
 * reader. Calm: a caption, no motion. The first workout of an exercise is its baseline, not a record.
 */
export const PrMark = ({ storageKey, rowKey, exerciseKey }: PrMarkProps): JSX.Element | null => {
  const row = useSetsRow(storageKey, rowKey)
  const previous = usePrevious(storageKey, exerciseKey)
  const unit = useWeightUnit()
  const value = newRecord(confirmedSets(row), previous)
  if (value === null) return null
  return (
    <span
      role="img"
      aria-label={workout.prSpoken(common.newPr, formatWeight(value, unit))}
      data-pr
      class="whitespace-nowrap font-semibold text-success-soft"
    >
      ★ {common.prMark}
    </span>
  )
}

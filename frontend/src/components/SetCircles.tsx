import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { useControl, useSetsRow } from '../hooks/useSetsRow'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as workout from '../i18n/en/workout'
import type { Exercise, SetRow } from '../types'
import { Icon } from '../ui/Icon'
import type { LoadSuggestion } from '../utils/progression'
import { type ClearedSet, toggleSet } from '../utils/setActions'
import { setCount, spokenControl } from '../utils/setEntries'

/** What a tap on a circle changed: a set confirmed, or `cleared` (the tapped set and the ones after it) taken back. */
export interface SetChange {
  setIndex: number
  done: boolean
  cleared: ClearedSet[]
}

interface SetCirclesProps {
  storageKey: string
  rowKey: string
  exercise: Exercise
  last: readonly SetRow[] | undefined
  /** The suggested weight: a set confirmed before the controls are touched uses it. */
  suggestion?: LoadSuggestion | undefined
  /** A set was confirmed, or a confirmed set and the sets after it were undone. */
  onSetDone: (change: SetChange) => void
}

/** How long the circle to tap is highlighted after a tap on one that is not next yet. */
const NUDGE_MS = 700

/**
 * The set line of an exercise in a workout: one numbered circle per set (36 px drawn in a 44 px hit
 * area, the drawn circle at the card's left edge). Sets are confirmed in order: a tap on the next
 * circle confirms it with the numbers the value pill shows; a tap on a later one confirms nothing
 * and highlights the next one; a tap on a confirmed circle undoes it and every set after it.
 * A circle that is not next yet is `aria-disabled`, not `disabled`, so it stays focusable and says
 * what to do first. It lives in the entry chunk, so confirming sets works without a connection.
 */
export const SetCircles = ({
  storageKey,
  rowKey,
  exercise,
  last,
  suggestion,
  onSetDone,
}: SetCirclesProps): JSX.Element => {
  const row = useSetsRow(storageKey, rowKey)
  const { kind, ctl } = useControl(storageKey, rowKey, exercise, last, suggestion)
  const unit = useWeightUnit()
  const count = setCount(exercise)
  const [nudge, setNudge] = useState<{ index: number; at: number } | null>(null)
  useEffect(() => {
    if (!nudge) return
    const timer = setTimeout(() => setNudge(null), NUDGE_MS)
    return () => clearTimeout(timer)
  }, [nudge])

  const next =
    Array.from({ length: count }, (_, i) => i).find((i) => row[i]?.done !== true) ?? count
  const lastDone = next - 1
  const name = exercise.name

  const tap = (index: number): void => {
    const result = toggleSet(rowKey, index, kind, ctl)
    if (result.kind === 'blocked') setNudge({ index: result.next, at: Date.now() })
    else if (result.kind === 'confirmed') onSetDone({ setIndex: index, done: true, cleared: [] })
    else onSetDone({ setIndex: index, done: false, cleared: result.cleared })
  }

  const labelFor = (i: number): string => {
    if (i < next) {
      return i === lastDone
        ? workout.circlesUndo(i + 1, name)
        : workout.circlesUndoWithLater(i + 1, name)
    }
    if (i === next)
      return workout.circlesConfirm(i + 1, count, name, spokenControl(kind, ctl, unit))
    return workout.circlesLater(i + 1, count, name, next + 1)
  }

  return (
    <div class="-ml-1 flex flex-wrap gap-1">
      {Array.from({ length: count }, (_, i) => {
        const entry = row[i]
        const done = i < next
        const isNext = i === next
        const nudged = nudge?.index === i
        return (
          <button
            key={i}
            type="button"
            aria-pressed={done}
            aria-disabled={!done && !isNext ? true : undefined}
            aria-label={labelFor(i)}
            data-set-state={done ? 'done' : isNext ? 'next' : 'later'}
            onClick={() => tap(i)}
            class="group flex h-11 w-11 shrink-0 select-none items-center justify-center p-1 [-webkit-touch-callout:none] focus-visible:outline-none"
          >
            <span
              key={nudged ? nudge.at : 'rest'}
              class={`flex h-9 w-9 flex-col items-center justify-center rounded-full border-2 text-caption font-semibold leading-none transition-colors duration-(--duration-fast) ease-out group-focus-visible:ring-2 group-focus-visible:ring-accent-hover group-active:scale-95 ${
                done
                  ? 'border-success bg-success text-white'
                  : isNext
                    ? nudged
                      ? 'motion-set-nudge border-text-primary bg-accent/50 text-text-primary'
                      : 'border-accent-hover bg-accent/20 text-text-primary'
                    : 'border-dashed border-grid bg-transparent text-text-muted'
              }`}
            >
              {done ? (
                <>
                  <span aria-hidden="true">
                    <Icon name="check" size={10} />
                  </span>
                  <span aria-hidden="true">{entry?.seconds ?? entry?.reps}</span>
                </>
              ) : (
                <span aria-hidden="true">{i + 1}</span>
              )}
            </span>
          </button>
        )
      })}
    </div>
  )
}

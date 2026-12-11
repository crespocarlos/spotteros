import type { ComponentChildren, JSX } from 'preact'
import { useContext, useId, useMemo, useState } from 'preact/hooks'
import * as workout from '../i18n/en/workout'
import { openExerciseOptions, PlanActionsContext, undoSwap } from '../planActions'
import { openSheet } from '../sheets'
import type { Exercise } from '../types'
import { Button } from '../ui/Button'
import { Collapsible, chevronClass, collapsibleTrigger } from '../ui/Collapsible'
import { Icon } from '../ui/Icon'
import { ExerciseCard } from './ExerciseCard'

/**
 * "How to": the guidance sheet of the exercise (muscles, where to find it, steps, video). With
 * `onOptions` it also offers "Feedback" (swap, rate, never again).
 */
export const openHowTo = (exercise: Exercise, onOptions?: () => void): void =>
  openSheet('guidance', { exercise, onOptions })

/** The row list of a day's exercises, the same in the preview and in a running workout. */
export const EXERCISE_LIST_CLASS = 'flex flex-col gap-1.5'

/**
 * The exercises of a day with nothing to tick: names, "sets × reps", "How to" and the check slot,
 * greyed. Showing it starts nothing: no timer, no workout.
 */
const DayPreview = ({ exercises }: { exercises: Exercise[] }): JSX.Element => {
  // No workout runs on a previewed day, so Swap is never locked here.
  const actions = useContext(PlanActionsContext)
  const handlers = useMemo(
    () =>
      exercises.map((exercise) => {
        const feedback = actions
          ? () => openExerciseOptions(actions, exercise, { exercises }, null)
          : undefined
        return {
          howTo: () => openHowTo(exercise, feedback),
          feedback,
          undoSwap: actions ? () => void undoSwap(actions, exercise) : undefined,
        }
      }),
    [exercises, actions],
  )
  return (
    <div class={EXERCISE_LIST_CLASS}>
      {exercises.map((exercise, idx) => (
        <ExerciseCard
          key={idx}
          exercise={exercise}
          checked={false}
          onHowTo={handlers[idx]?.howTo ?? (() => openHowTo(exercise))}
          onOptions={handlers[idx]?.feedback}
          onUndoSwap={handlers[idx]?.undoSwap}
        />
      ))}
    </div>
  )
}

interface DaySummaryProps {
  day: { title: string; exercises: Exercise[] }
  /** The lines under the title, worded by the caller. */
  children?: ComponentChildren
  /** "Start" on Today, "Start this day instead" on Plan. Absent: no button (another workout is running). */
  startLabel?: string | undefined
  /** Start cannot be pressed yet. */
  startDisabled?: boolean
  /** Why: the line shown under the button. */
  startHint?: string
  onStart?: () => void
}

/**
 * A workout that is not the one in focus, as a compact row (Today and Plan): the left side opens
 * the exercises, the right is Start (or, on Plan, a longer action on its own line).
 */
export const DaySummary = ({
  day,
  children,
  startLabel,
  startDisabled = false,
  startHint = workout.updatingBlock,
  onStart,
}: DaySummaryProps): JSX.Element => {
  const [open, setOpen] = useState(false)
  // Mounted before it opens: see Collapsible's `warm`.
  const [warm, setWarm] = useState(false)
  const warmUp = (): void => setWarm(true)
  const panel = useId()
  const canStart = startLabel !== undefined && onStart !== undefined
  const inline = startLabel === workout.dayStart
  return (
    <div class="px-4 py-2">
      <div class="flex items-center gap-2">
        <button
          type="button"
          {...collapsibleTrigger(open, panel)}
          onClick={() => setOpen((v) => !v)}
          onPointerDown={warmUp}
          onFocus={warmUp}
          onMouseEnter={warmUp}
          class="-ml-2 flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-control px-2 text-left focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-surface-2"
        >
          <span class="min-w-0 flex-1">
            <span class="block break-words text-base font-semibold text-text-primary">
              {day.title}
            </span>
            {children}
          </span>
          <Icon name="chevron" size={16} class={`text-text-muted ${chevronClass(open)}`} />
        </button>
        {inline && canStart && (
          <Button variant="secondary" onClick={onStart} disabled={startDisabled}>
            {startLabel}
          </Button>
        )}
      </div>
      {!inline && canStart && (
        <Button class="mt-2" variant="secondary" full onClick={onStart} disabled={startDisabled}>
          {startLabel}
        </Button>
      )}
      {startDisabled && canStart && <p class="mt-2 text-caption text-text-muted">{startHint}</p>}
      <Collapsible open={open} id={panel} warm={warm}>
        <div class="pb-2 pt-2">
          <DayPreview exercises={day.exercises} />
        </div>
      </Collapsible>
    </div>
  )
}

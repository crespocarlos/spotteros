// The exercise card, in focus mode. Every exercise is one compact row (name, "How to", the
// prescription and the progress); only the current exercise is open, with its set circles and the
// value pill that opens the editor sheet. The grid (docs/ux/card-variants.md, "The grid"):
//
//   padding 12 px above and below, 16 px left and right (`px-card-x py-card-y`)
//   columns   [ title block (1fr) | How to (3rem) ], 12 px between; with Feedback (`onOptions`)
//             [ title block (1fr) | Feedback + How to (5.5rem) ]: the speech-bubble icon right before
//             "How to" on a closed row (12 px between icon and text), "Feedback" on the pill line of
//             the open one (the column stays, so the name wraps the same whether open or closed)
//   line 1    the name, 14 px semibold, 17.5 px line box, wraps to as many lines as it needs
//   line 2    the meta line, 12 px, 4 px under the name, at the same left edge:
//             prescription and progress ("0/4" and a dot per set), or a check and the prescription when done
//   hit areas the name block reaches up to the card's top edge (44 px or more, nothing below its text)
//   open      the circles (drawn circle on the left edge), then the value pill on its own line, right-aligned
//
// "How to" sits on the baseline of the name's first line: a 44 px button that is taken out of the flow
// (absolute), so its hit area adds no height and overlaps no other control. The Feedback icon's 44 px
// square sits in the same absolute group, centred on the name's first line, ending where How to's starts.
import type { JSX } from 'preact'
import { useEffect, useId, useRef } from 'preact/hooks'
import type { RowRecord } from '../hooks/useRecords'
import { resolveControl, useControl, useSetsRow } from '../hooks/useSetsRow'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as app from '../i18n/en/app'
import { logger } from '../logger'
import { openSheet } from '../sheets'
import type { Exercise, SetRow } from '../types'
import { Button } from '../ui/Button'
import { Collapsible, collapsibleTrigger } from '../ui/Collapsible'
import { Icon } from '../ui/Icon'
import { preloadExerciseIds } from '../utils/exerciseKeys'
import { prefersReducedMotion } from '../utils/motion'
import {
  prescriptionLabel,
  prescriptionNote,
  prescriptionSpoken,
  restLabel,
} from '../utils/prescription'
import type { LoadSuggestion } from '../utils/progression'
import { pure } from '../utils/pure'
import { swipeConfirm, swipeUndo } from '../utils/setActions'
import { chipLabel, controlKey, setCount, spokenControl } from '../utils/setEntries'
import { setsStore } from '../utils/setsStore'
import { type SetChange, SetCircles } from './SetCircles'
import { SwipeRow } from './SwipeRow'

/** A chunk loaded ahead of need: a failure is expected (offline, a new deploy) and retried when opened. */
const warm = (load: Promise<unknown>): void => {
  load.catch((error: unknown) => logger.warn('preload', error))
}

/**
 * Load the editor sheet, the "How to" sheet, the crash screen and the effort rating after Done ahead of need, and
 * the exercise-id map when online; failures are only logged (the chunk is retried when opened). Those chunks are precached, so this
 * works offline too, and once loaded they stay in memory even if another open page switches the app to a new
 * version and its precache replaces this version's files (docs/toolchain.md, "Updates").
 */
export const warmSets = (): void => {
  warm(import('./SetEditorSheet'))
  warm(import('./GuidanceSheet'))
  warm(import('../screens/Crash'))
  warm(import('./EffortPrompt'))
  if (navigator.onLine) void preloadExerciseIds()
}

/** What the card needs to log sets; absent while the workout has not started (the card is a preview). */
export interface SetsConfig {
  storageKey: string
  /** The row's key in the sets draft (the same key the rest bar uses). */
  rowKey: string
  /** Last time's sets for this exercise, when there is a history. */
  last: readonly SetRow[] | undefined
  /** The suggested weight (`utils/progression.ts`): the controls start at it, the pill says why. */
  suggestion?: LoadSuggestion | undefined
  /** The exercise's key and the "PR" marker, once its earlier best is read (`useRecords`); absent: nothing to mark. */
  record?: RowRecord | undefined
  /** A set was confirmed or undone. */
  onSetDone: (change: SetChange) => void
  /** A swipe confirmed this many sets (the caller offers Undo). */
  onSwiped?: ((count: number) => void) | undefined
}

export interface ExerciseCardProps {
  exercise: Exercise
  checked: boolean
  /**
   * Complete or undo the exercise (the swipe, and the last set). Without it the card is a preview:
   * the same layout, nothing to log.
   */
  onToggle?: (() => void) | undefined
  /** The "How to" button: opens the guidance sheet of the exercise. */
  onHowTo: () => void
  /** Set logging for the workout in progress. */
  sets?: SetsConfig | undefined
  /** Play the one-time swipe hint on this card. */
  hint?: boolean
  /** The swipe hint has started playing. */
  onHintPlayed?: (() => void) | undefined
  /** This exercise is the open one (focus mode). */
  open?: boolean | undefined
  /** Tap on the name or the meta line: open this exercise, or close it when it is the open one. */
  onOpen?: (() => void) | undefined
  /** "Feedback" on the row: the Feedback sheet (swap, rate, never again). Absent: no Feedback column. */
  onOptions?: (() => void) | undefined
  /** Undo on a swapped row: the exercise the coach planned comes back. */
  onUndoSwap?: (() => void) | undefined
}

/** The most dots drawn for the sets of a collapsed row; more sets show the count only (the line never wraps). */
const MAX_DOTS = 5

/**
 * The swipe of a started card: right to left confirms every set not confirmed yet with the numbers
 * the pill shows and completes the exercise; left to right takes back the sets that swipe confirmed
 * (the ones confirmed by hand stay) and reopens it.
 */
const swipeHandler = ({
  exercise,
  checked,
  onToggle,
  sets,
}: ExerciseCardProps): (() => void) | undefined => {
  if (!onToggle || !sets) return onToggle
  return () => {
    setsStore.bind(sets.storageKey)
    if (checked) {
      swipeUndo(sets.rowKey)
      onToggle()
      return
    }
    const { kind, ctl } = resolveControl(
      setsStore.get(controlKey(sets.rowKey))[0],
      exercise,
      sets.last,
      sets.suggestion,
    )
    const confirmed = swipeConfirm(sets.rowKey, setCount(exercise), kind, ctl)
    onToggle()
    sets.onSwiped?.(confirmed.length)
  }
}

const ACTION_CLASS =
  'flex h-11 items-center rounded-control text-accent-hover transition-colors duration-(--duration-fast) ease-out focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-border/60'

/**
 * "How to" on the baseline of the name's first line, at the right content edge, with a 44 px hit area
 * that adds no height (taken out of the flow). With `onOptions` the column is wider and the closed row
 * puts the Feedback icon just before it: two 44 px buttons side by side, the icon centred in its
 * square, so 12 px of the square's padding is the whole visible gap between the icon and "How to"
 * (How to's button starts at its text). The open row has "Feedback" on the pill line instead.
 */
const RowActions = ({
  exercise,
  onHowTo,
  onOptions,
  showFeedback,
}: Pick<ExerciseCardProps, 'exercise' | 'onHowTo' | 'onOptions'> & {
  showFeedback: boolean
}): JSX.Element => (
  <div class="relative col-start-2 row-start-1">
    <div class="absolute -right-3 -top-3 flex">
      {onOptions && showFeedback && (
        <button
          type="button"
          aria-label={app.exerciseFeedbackFor(exercise.name)}
          onClick={onOptions}
          data-feedback
          class={`${ACTION_CLASS} w-11 justify-center`}
        >
          <Icon name="feedback" size={20} />
        </button>
      )}
      <button
        type="button"
        aria-label={app.exerciseHowToFor(exercise.name)}
        onClick={onHowTo}
        data-how-to
        class={`${ACTION_CLASS} ${onOptions ? 'min-w-11' : 'w-[4.25rem]'} justify-end whitespace-nowrap pb-[2.5px] pr-3 text-card-title font-semibold`}
      >
        <span data-how-to-text>{app.exerciseHowTo}</span>
      </button>
    </div>
  </div>
)

/** The prescription as "4 × 6–8", with its spoken form for a screen reader. */
const Prescription = ({ exercise }: { exercise: Exercise }): JSX.Element => {
  const spoken = prescriptionSpoken(exercise.prescription)
  return (
    <span data-meta-text class="whitespace-nowrap">
      <span aria-hidden={spoken ? true : undefined}>
        {prescriptionLabel(exercise.prescription)}
      </span>
      {spoken && <span class="sr-only">{spoken}</span>}
    </span>
  )
}

/** "2/4" and a dot per set (decorative): one image for a screen reader, "2 of 4 sets done". */
const Progress = ({
  storageKey,
  rowKey,
  count,
}: {
  storageKey: string
  rowKey: string
  count: number
}): JSX.Element => {
  const row = useSetsRow(storageKey, rowKey)
  const done = row.filter((e) => e?.done).length
  return (
    <span
      role="img"
      aria-label={app.exerciseProgress(done, count)}
      data-progress
      class="flex items-center gap-1.5"
    >
      <span class="tabular-nums">
        {done}/{count}
      </span>
      {count <= MAX_DOTS && (
        <span class="flex gap-0.5">
          {Array.from({ length: count }, (_, i) => (
            <span
              key={i}
              class={`h-1.5 w-1.5 rounded-pill ${row[i]?.done ? 'bg-success' : 'bg-border'}`}
            />
          ))}
        </span>
      )}
    </span>
  )
}

/**
 * Line 2. Done: a check, then the prescription. Open or a preview: the prescription and the rest
 * after each set. Collapsed and started: the prescription and the progress.
 */
const MetaLine = ({
  exercise,
  checked,
  sets,
  open,
}: {
  exercise: Exercise
  checked: boolean
  sets: SetsConfig | undefined
  open: boolean
}): JSX.Element => (
  <span
    data-meta
    class="mt-meta-gap flex min-h-4 flex-wrap items-center gap-x-2 text-caption text-text-secondary"
  >
    {checked && (
      <span class="text-success-soft" data-meta-icon aria-hidden="true">
        <Icon name="check" size={14} />
      </span>
    )}
    <Prescription exercise={exercise} />
    {checked && <span class="sr-only">{app.exerciseDone(setCount(exercise))}</span>}
    {!checked && (open || !sets) && exercise.rest && (
      <span class="whitespace-nowrap">
        <span aria-hidden="true">{app.exerciseRest(restLabel(exercise.rest))}</span>
        <span class="sr-only">{app.exerciseRestSpoken(restLabel(exercise.rest))}</span>
      </span>
    )}
    {!checked && !open && sets && (
      <Progress storageKey={sets.storageKey} rowKey={sets.rowKey} count={setCount(exercise)} />
    )}
    {sets?.record && (
      <sets.record.Mark
        storageKey={sets.storageKey}
        rowKey={sets.rowKey}
        exerciseKey={sets.record.exerciseKey}
      />
    )}
  </span>
)

/**
 * The small value pill: what the next set will use. 28 px drawn in a 44 px hit area; it opens the editor
 * sheet. While it shows the suggested weight and reps, the reason sits on its own line under it.
 */
const ValuePill = ({ exercise, sets }: { exercise: Exercise; sets: SetsConfig }): JSX.Element => {
  const { suggestion } = sets
  const { kind, ctl } = useControl(sets.storageKey, sets.rowKey, exercise, sets.last, suggestion)
  const unit = useWeightUnit()
  const matches = suggestion && ctl.weight === suggestion.weightKg && ctl.reps === suggestion.reps
  const reason = matches ? suggestion.reason : null
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={app.exerciseWeightAndReps(exercise.name, spokenControl(kind, ctl, unit))}
        data-pill
        onPointerDown={() => warm(import('./SetEditorSheet'))}
        onClick={() =>
          openSheet('setEditor', {
            exercise,
            storageKey: sets.storageKey,
            rowKey: sets.rowKey,
            last: sets.last,
            suggestion,
          })
        }
        class="ml-auto flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-control focus-visible:ring-2 focus-visible:ring-accent-hover"
      >
        <span
          aria-hidden="true"
          class="whitespace-nowrap rounded-pill bg-surface px-3 py-1 text-card-title font-semibold tabular-nums text-accent-hover transition-colors duration-(--duration-fast) ease-out"
        >
          {chipLabel(kind, ctl, unit)}
        </span>
      </button>
      {reason && (
        <span data-suggestion class="w-full text-right text-caption text-text-secondary">
          {reason}
        </span>
      )}
    </>
  )
}

/**
 * When a card opens on its own (the exercise before it was finished) and some of it is off screen,
 * scroll the page the least that shows it, smoothly (at once under reduced motion). A card that is
 * already in view never moves the page, and nothing scrolls when the card is first drawn.
 */
const useRevealWhenOpened = (card: { current: HTMLElement | null }, open: boolean): void => {
  const was = useRef(open)
  useEffect(() => {
    const opened = open && !was.current
    was.current = open
    if (!opened) return
    const reduced = prefersReducedMotion()
    const timer = setTimeout(
      () =>
        card.current?.scrollIntoView?.({ block: 'nearest', behavior: reduced ? 'auto' : 'smooth' }),
      reduced ? 0 : 240,
    )
    return () => clearTimeout(timer)
  }, [open, card])
}

/** A card that closes while the keyboard focus is inside it keeps the focus on its own header. */
const useKeepFocusWhenClosed = (
  card: { current: HTMLElement | null },
  header: { current: HTMLElement | null },
  open: boolean,
): void => {
  const was = useRef(open)
  useEffect(() => {
    const closed = !open && was.current
    was.current = open
    if (closed && card.current?.contains(document.activeElement)) header.current?.focus()
  }, [open, card, header])
}

const ExerciseCardRow = ({
  exercise,
  checked,
  onToggle,
  onHowTo,
  sets,
  hint = false,
  onHintPlayed,
  open = false,
  onOpen,
  onOptions,
  onUndoSwap,
}: ExerciseCardProps): JSX.Element => {
  const uid = useId()
  const logging = sets !== undefined
  const expanded = logging && open
  const detailId = `${uid}-detail`
  const card = useRef<HTMLDivElement>(null)
  const header = useRef<HTMLButtonElement>(null)
  useRevealWhenOpened(card, expanded)
  useKeepFocusWhenClosed(card, header, expanded)
  const note = prescriptionNote(exercise.prescription)

  const text = (
    <>
      <span data-title class="block break-words text-card-title font-semibold text-text-primary">
        {exercise.name}
      </span>
      <MetaLine exercise={exercise} checked={checked} sets={sets} open={expanded} />
      {note && (expanded || !logging) && (
        <span class="mt-meta-gap block text-caption text-text-secondary">{note}</span>
      )}
    </>
  )
  // The header's hit area reaches up to the card's top edge (-mt-3 pt-3): 44 px or more, no taller row, and clear of the circles below.
  const headClass = 'col-start-1 row-start-1 -mt-3 block min-w-0 pt-3 text-left'
  return (
    <SwipeRow
      checked={checked}
      onToggle={swipeHandler({ exercise, checked, onToggle, onHowTo, sets })}
      hint={hint}
      onHintPlayed={onHintPlayed}
      surface={checked ? 'bg-success/15' : 'bg-surface-2'}
    >
      {/* biome-ignore lint/a11y/useSemanticElements: a fieldset brings default borders and min-width; the group only names the card */}
      <div
        ref={card}
        role="group"
        aria-label={exercise.name}
        data-done={checked ? 'true' : 'false'}
        data-open={expanded ? 'true' : 'false'}
        class={`card-scroll grid ${onOptions ? 'grid-cols-[minmax(0,1fr)_5.5rem]' : 'grid-cols-[minmax(0,1fr)_3rem]'} gap-x-3 px-card-x py-card-y`}
      >
        {logging ? (
          <button
            ref={header}
            type="button"
            {...collapsibleTrigger(expanded, detailId)}
            onClick={onOpen}
            data-head
            class={`${headClass} rounded-control focus-visible:ring-2 focus-visible:ring-accent-hover`}
          >
            {text}
          </button>
        ) : (
          <div data-head class={headClass}>
            {text}
          </div>
        )}
        <RowActions
          exercise={exercise}
          onHowTo={onHowTo}
          onOptions={onOptions}
          showFeedback={!expanded}
        />
        {exercise.swappedFrom && (
          <div data-swapped class="col-span-2 flex items-center justify-between gap-2">
            <span class="min-w-0 break-words text-caption text-text-secondary">
              {app.exerciseSwappedFrom(exercise.swappedFrom.name)}
            </span>
            {onUndoSwap && (
              <Button
                variant="ghost"
                class="-mr-3 shrink-0"
                aria-label={app.exerciseUndoSwap(exercise.swappedFrom.name)}
                onClick={onUndoSwap}
              >
                {app.undo}
              </Button>
            )}
          </div>
        )}
        <Collapsible open={expanded} id={detailId} class="col-span-2">
          {sets && (
            <div class="pt-meta-gap">
              <SetCircles
                storageKey={sets.storageKey}
                rowKey={sets.rowKey}
                exercise={exercise}
                last={sets.last}
                suggestion={sets.suggestion}
                onSetDone={sets.onSetDone}
              />
              {/* Feedback and the pill share a line; on a narrow screen with a heavy load the pill wraps under, right-aligned. */}
              <div class="flex flex-wrap items-center justify-end">
                {onOptions && (
                  <Button
                    variant="ghost"
                    class="-ml-3 mr-auto"
                    aria-label={app.exerciseFeedbackFor(exercise.name)}
                    onClick={onOptions}
                  >
                    <Icon name="feedback" size={20} class="text-accent-hover" />
                    {app.exerciseFeedback}
                  </Button>
                )}
                <ValuePill exercise={exercise} sets={sets} />
              </div>
            </div>
          )}
        </Collapsible>
      </div>
    </SwipeRow>
  )
}

export const ExerciseCard = pure(ExerciseCardRow)

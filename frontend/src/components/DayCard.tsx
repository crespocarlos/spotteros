import type { JSX } from 'preact'
import { useContext, useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import { useLastSets } from '../hooks/useLastSets'
import { useRecords } from '../hooks/useRecords'
import type { ToastApi } from '../hooks/useToast'
import { useWeightUnit } from '../hooks/useWeightUnit'
import { openExerciseOptions, PlanActionsContext, undoSwap } from '../planActions'
import { openSheet } from '../sheets'
import { dayStatusLine } from '../stats/dayStatus'
import type { Day } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Collapsible, chevronClass, collapsibleTrigger } from '../ui/Collapsible'
import { Icon } from '../ui/Icon'
import { buildExerciseKey } from '../utils/buildExerciseKey'
import { FOCUS_CLOSED, focusIndex, nextOpen } from '../utils/cardFocus'
import { localDate, localToday, relativeDay } from '../utils/dates'
import { hapticTick } from '../utils/haptics'
import { estimateMinutes } from '../utils/prescription'
import { type LoadContext, suggestLoad } from '../utils/progression'
import { type ClearedSet, restoreSets, swipeKey, swipeUndo } from '../utils/setActions'
import { allDone, setCount } from '../utils/setEntries'
import { setsStore } from '../utils/setsStore'
import { isRecord, readJson, writeJson } from '../utils/storage'
import { DaySummary, EXERCISE_LIST_CLASS, openHowTo } from './DaySummary'
import { ExerciseCard, type SetsConfig } from './ExerciseCard'
import type { SetChange } from './SetCircles'

interface DayCardProps {
  day: Day
  dayIdx: number
  activeDay: number | null
  isRecommended: boolean
  /** The recommended day, drawn as the hero card; every other inactive day is a compact row. */
  hero?: boolean
  /** Why Start is disabled, in words (the plan is unconfirmed, the history is loading). */
  startHint?: string
  /** Play the one-time swipe hint on the first exercise of the active day. */
  swipeHint?: boolean
  log: Record<string, number>
  logLastDone: Record<string, string>
  /** The history has loaded: until then the count and the last-done pill are placeholders. */
  logReady: boolean
  /** The history request failed: the placeholders become a dash instead of pulsing forever. */
  logFailed?: boolean
  /** The plan is still the saved copy, not yet confirmed by the server: Start waits. */
  startDisabled?: boolean
  /** Done was sent and the server has not answered: the button is disabled. */
  saving: boolean
  storageKey: string
  /** The block's first day and the lighter weeks running on the workout's day, for the suggested weight. */
  load?: LoadContext
  onStart: () => void
  onReset: () => void
  onDone: () => void
  /** An exercise was ticked: start the pinned rest with its rest string. */
  onRestStart: (rest: string, exerciseKey: string) => void
  /** An exercise was unticked: cancel the rest it started, if it is the one running. */
  onRestCancel: (exerciseKey: string) => void
  /** A short message with an Undo: a swipe confirmed sets. */
  onNotice?: ToastApi['flash'] | undefined
}

const loadChecked = (storageKey: string, dayIdx: number, count: number): boolean[] => {
  const saved = readJson(storageKey, isRecord) ?? {}
  return Array.from({ length: count }, (_, j) => !!saved[buildExerciseKey(dayIdx, j)])
}

const persistChecked = (storageKey: string, dayIdx: number, checked: boolean[]): void => {
  const saved = readJson(storageKey, isRecord) ?? {}
  checked.forEach((val, j) => {
    const key = buildExerciseKey(dayIdx, j)
    if (val && !saved[key]) saved[key] = new Date().toISOString()
    else if (!val) delete saved[key]
  })
  writeJson(storageKey, saved)
}

/**
 * The card that holds the day in focus is named only while Start's View Transition runs (never at
 * rest, so a tab change cannot capture it as its own layer above the tab bar): `withTransition`
 * sets and removes the name on the element carrying this `data-transition-name`.
 */
export const WORKOUT_CARD_TRANSITION_NAME = 'workout-card'

/** No block around the card: no deload, and no restore after one. */
const NO_LOAD_CONTEXT: LoadContext = { blockFrom: '', deload: null }

export const DayCard = ({
  day,
  dayIdx,
  activeDay,
  isRecommended,
  hero = false,
  startHint,
  swipeHint = false,
  log,
  logLastDone,
  logReady,
  logFailed = false,
  startDisabled = false,
  saving,
  storageKey,
  load = NO_LOAD_CONTEXT,
  onStart,
  onReset,
  onDone,
  onRestStart,
  onRestCancel,
  onNotice,
}: DayCardProps): JSX.Element => {
  const isActive = activeDay === dayIdx
  const isOtherActive = activeDay !== null && !isActive
  const completionCount = log[day.title] ?? 0
  // The day in focus (the recommended one, or the one being done) is one card whose parts open and
  // close; every other day is a compact row.
  const primary = hero || isActive

  const [checked, setChecked] = useState<boolean[]>(() =>
    loadChecked(storageKey, dayIdx, day.exercises.length),
  )
  useEffect(() => {
    if (!isActive) {
      setChecked(loadChecked(storageKey, dayIdx, day.exercises.length))
    }
  }, [isActive, day.exercises.length, storageKey, dayIdx])
  // Starting shows the list for the whole workout; finishing returns to the collapsed hero.
  const [previewOpen, setPreviewOpen] = useState(false)
  useEffect(() => {
    if (isActive) setPreviewOpen(false)
  }, [isActive])
  // The list is mounted before it opens (pointerdown, focus or hover on the trigger, or when the
  // browser is idle), so the open animation never includes the mount.
  const [warm, setWarm] = useState(false)
  const warmUp = (): void => setWarm(true)
  useEffect(() => {
    if (!primary || warm) return
    const idle = window.requestIdleCallback
    if (idle) {
      const handle = idle(warmUp, { timeout: 1500 })
      return () => window.cancelIdleCallback?.(handle)
    }
    const timer = setTimeout(warmUp, 300)
    return () => clearTimeout(timer)
  }, [primary, warm])
  const uid = useId()

  // Focus mode: the open exercise is the one the person chose, else the first not done. Finishing the
  // open one opens the next still to do; undoing a finished one opens it again.
  const [pinned, setPinned] = useState<number | null>(null)
  useEffect(() => {
    if (!isActive) setPinned(null)
  }, [isActive])
  const focus = focusIndex(checked, pinned)
  const focusRef = useRef(focus)
  focusRef.current = focus
  const focusHandlers = useMemo(
    () =>
      day.exercises.map((_, idx) => () => setPinned(focusRef.current === idx ? FOCUS_CLOSED : idx)),
    [day.exercises],
  )

  const checkedCount = checked.filter(Boolean).length
  const total = day.exercises.length
  const progress = total > 0 ? (checkedCount / total) * 100 : 0

  // Complete or undo an exercise: the state and the stored time. The rest bar is the caller's.
  const applyChecked = (idx: number, value: boolean): void => {
    const next = [...checked]
    next[idx] = value
    if (value) {
      if (focus === idx) setPinned(nextOpen(next, idx))
    } else setPinned(idx)
    setChecked(next)
    persistChecked(storageKey, dayIdx, next)
  }

  // The swipe (and the last set) completes an exercise or takes the completion back.
  const toggleExercise = (idx: number): void => {
    const value = !checked[idx]
    applyChecked(idx, value)
    const exerciseKey = buildExerciseKey(dayIdx, idx)
    if (value) {
      hapticTick()
      onRestStart(day.exercises[idx]?.rest ?? '', exerciseKey)
    } else onRestCancel(exerciseKey)
  }

  // A set was confirmed or undone (its numbers are already in the sets draft). Confirming starts the
  // rest; confirming the last one completes the exercise. Undoing a set takes back it and the sets
  // after it (they were confirmed in order): the rest the latest one started is cancelled, the
  // completion is undone when confirming every set had completed it, and when more than one set went
  // a message offers an Undo that puts exactly those back.
  const setConfirmed = (idx: number, change: SetChange): void => {
    const exercise = day.exercises[idx]
    if (!exercise) return
    const exerciseKey = buildExerciseKey(dayIdx, idx)
    const row = setsStore.get(exerciseKey)
    const total = setCount(exercise)
    if (change.done) {
      hapticTick()
      onRestStart(exercise.rest_s ? `${exercise.rest_s}s` : exercise.rest, exerciseKey)
      if (!checked[idx] && allDone(row, total)) applyChecked(idx, true)
      return
    }
    onRestCancel(exerciseKey)
    const left = row.filter((e) => e?.done).length
    if (checked[idx] && left + change.cleared.length === total) applyChecked(idx, false)
    if (change.cleared.length > 1 && onNotice) {
      const cleared = change.cleared
      onNotice(
        `${cleared.length} sets cleared`,
        { label: 'Undo', run: () => restoreRef.current(idx, cleared) },
        true,
      )
    }
  }

  // Undo of a cleared tail: the same sets with their numbers, and the completion they had.
  const restoreCleared = (idx: number, cleared: ClearedSet[]): void => {
    const exercise = day.exercises[idx]
    if (!exercise) return
    setsStore.bind(storageKey)
    const exerciseKey = buildExerciseKey(dayIdx, idx)
    if (restoreSets(exerciseKey, cleared) && !checkedRef.current[idx]) {
      if (allDone(setsStore.get(exerciseKey), setCount(exercise))) applyChecked(idx, true)
    }
  }

  // A swipe confirmed `count` sets (on a row that may be closed): say so, with an Undo that takes back
  // exactly those sets, rests no more and puts the focus where it was before the swipe.
  const swiped = (idx: number, count: number, before: number): void => {
    if (count === 0 || !onNotice) return
    onNotice(
      `${count} ${count === 1 ? 'set' : 'sets'} confirmed`,
      {
        label: 'Undo',
        run: () => {
          const exerciseKey = buildExerciseKey(dayIdx, idx)
          setsStore.bind(storageKey)
          swipeUndo(exerciseKey)
          if (checkedRef.current[idx]) toggleRef.current(idx)
          setPinned(before)
        },
      },
      true,
    )
  }

  // Feedback and Undo of a swap. A swap is refused while the exercise has any state in the workout in
  // progress (a confirmed set, a swipe, its completion): those belong to the exercise on show.
  const actions = useContext(PlanActionsContext)
  const swapLock = (idx: number): string | null => {
    if (!isActive) return null
    const rowKey = buildExerciseKey(dayIdx, idx)
    setsStore.bind(storageKey)
    const started =
      checkedRef.current[idx] ||
      setsStore.get(rowKey).some((e) => e?.done) ||
      setsStore.get(swipeKey(rowKey)).length > 0
    return started ? 'You have started this exercise. Undo its sets to swap it.' : null
  }
  const showOptions = (idx: number): void => {
    const exercise = day.exercises[idx]
    if (actions && exercise) openExerciseOptions(actions, exercise, day, swapLock(idx))
  }
  const undoRowSwap = (idx: number): void => {
    const exercise = day.exercises[idx]
    if (!actions || !exercise) return
    const locked = swapLock(idx)
    if (locked) actions.notify(locked)
    else void undoSwap(actions, exercise)
  }

  // One stable callback per row, so a row whose props did not change is not rendered again.
  const actionsRef = useRef(actions)
  actionsRef.current = actions
  const optionsRef = useRef(showOptions)
  optionsRef.current = showOptions
  const undoSwapRef = useRef(undoRowSwap)
  undoSwapRef.current = undoRowSwap
  const toggleRef = useRef(toggleExercise)
  toggleRef.current = toggleExercise
  const setRef = useRef(setConfirmed)
  setRef.current = setConfirmed
  const restoreRef = useRef(restoreCleared)
  restoreRef.current = restoreCleared
  const swipedRef = useRef(swiped)
  swipedRef.current = swiped
  const checkedRef = useRef(checked)
  checkedRef.current = checked
  const rowHandlers = useMemo(
    () =>
      day.exercises.map((exercise, idx) => ({
        toggle: () => toggleRef.current(idx),
        // "Feedback" in the how-to as well as on the row itself.
        howTo: () =>
          openHowTo(exercise, actionsRef.current ? () => optionsRef.current(idx) : undefined),
        setDone: (change: SetChange) => setRef.current(idx, change),
        // `focusRef` still holds the open exercise from before this swipe: the toggle's re-render is not here yet.
        swiped: (count: number) => swipedRef.current(idx, count, focusRef.current),
        options: () => optionsRef.current(idx),
        undoSwap: () => undoSwapRef.current(idx),
      })),
    [day.exercises],
  )
  // Last time's sets are fetched once when the workout starts; the rows show the target alone
  // until (or unless) they arrive. The suggested weight comes from them.
  const lastSets = useLastSets(day.exercises, isActive, load.blockFrom)
  // The earlier best of each exercise, read in the same wait: a row marks a personal record against it.
  const records = useRecords(day.exercises, isActive, storageKey)
  const unit = useWeightUnit()
  const setsConfigs = useMemo<(SetsConfig | undefined)[]>(
    () =>
      day.exercises.map((exercise, idx) => {
        if (!isActive) return undefined
        const last = lastSets[idx]
        const suggestion = suggestLoad({
          exercise,
          last: last?.sets,
          lastDay: localDate(last?.logged_at ?? ''),
          earlier: last?.earlier,
          unit,
          ...load,
        })
        return {
          storageKey,
          rowKey: buildExerciseKey(dayIdx, idx),
          last: last?.sets,
          suggestion: suggestion ?? undefined,
          record: records[idx],
          onSetDone: rowHandlers[idx]?.setDone ?? (() => {}),
          onSwiped: rowHandlers[idx]?.swiped,
        }
      }),
    [day.exercises, isActive, storageKey, dayIdx, lastSets, records, rowHandlers, unit, load],
  )

  const everyDone = checkedCount === total

  const lastDoneIso = logLastDone[day.title]
  const lastDone = lastDoneIso ? localDate(lastDoneIso) || null : null
  const today = localToday()
  const count = day.exercises.length
  const exercises = `${count} ${count === 1 ? 'exercise' : 'exercises'}`
  const status = dayStatusLine({ lastDone, today, timesThisBlock: completionCount })
  const waiting = !logReady && !logFailed
  const listOpen = isActive || previewOpen
  const listId = `${uid}-list`

  const cardClass = isOtherActive ? 'opacity-50' : ''

  if (!primary) {
    return (
      <Card class={cardClass}>
        <div class="absolute left-0 top-0 h-full w-1 bg-border" />
        <DaySummary
          day={day}
          startLabel={isOtherActive ? undefined : 'Start'}
          startDisabled={startDisabled}
          {...(startHint ? { startHint } : {})}
          onStart={onStart}
        >
          {waiting ? (
            <span class="mt-1 block h-3 w-28 animate-pulse rounded bg-surface-2" />
          ) : (
            <span class="block truncate text-caption text-text-muted">
              {logFailed && !logReady
                ? `${exercises} · —`
                : `${exercises} · ${lastDone ? relativeDay(lastDone, today) : 'not done yet'}`}
            </span>
          )}
        </DaySummary>
      </Card>
    )
  }

  // The same padding, radius and border in both states; only the border colour and a soft glow
  // change. The title stays where it is: the facts and Start close, the brief, progress and the
  // Done buttons open, and the exercise rows keep their layout (the check slot is only enabled).
  return (
    <Card active={isActive} transitionName={WORKOUT_CARD_TRANSITION_NAME}>
      <div class={`absolute left-0 top-0 h-full w-1 ${isActive ? 'bg-accent' : 'bg-border'}`} />
      <div class="p-5">
        <p class="h-4 text-caption font-semibold uppercase tracking-widest text-accent-hover">
          {isActive ? 'Workout in progress' : isRecommended ? 'Next up' : ''}
        </p>
        <h3 class="line-clamp-2 text-xl font-semibold text-text-primary">{day.title}</h3>

        <Collapsible open={!isActive} id={`${uid}-facts`}>
          <div class="pt-1">
            <p class="text-sm text-text-secondary">
              {exercises} · about {estimateMinutes(day.exercises)} min
            </p>
            <p class="mt-1 flex items-center gap-1.5 text-caption text-text-muted">
              <Icon name="clock" size={14} />
              {waiting ? (
                <span class="h-3 w-40 animate-pulse rounded bg-surface-2" />
              ) : logFailed && !logReady ? (
                <span>—</span>
              ) : (
                <span>
                  <span class={status.warn ? 'text-warning-soft' : ''}>{status.last}</span>
                  {status.rest}
                </span>
              )}
            </p>
          </div>
        </Collapsible>

        <Collapsible open={isActive} id={`${uid}-progress`}>
          <div class="flex flex-col gap-3 pt-3">
            {day.coach_brief && (
              <div>
                <Button variant="secondary" onClick={() => openSheet('brief', { day })}>
                  <Icon name="help" size={18} /> Coach's brief
                </Button>
              </div>
            )}
            <div>
              <div class="mb-1 flex items-center justify-between text-xs text-text-secondary">
                <span>Progress</span>
                <span>
                  {checkedCount}/{total}
                </span>
              </div>
              <div class="h-1.5 overflow-hidden rounded-pill bg-surface-2">
                <div
                  class={`h-full origin-left rounded-pill transition-transform duration-(--duration-slow) ease-out ${progress >= 100 ? 'bg-success' : 'bg-accent'}`}
                  style={{ transform: `scaleX(${progress / 100})` }}
                />
              </div>
            </div>
            <p class="text-caption text-text-muted">
              Each exercise shows sets × reps: 4 × 8 is 4 sets of 8 repetitions.
            </p>
            {swipeHint && (
              <p class="flex items-center gap-1.5 text-sm text-text-secondary">
                <Icon name="back" size={16} class="shrink-0" />
                Swipe a row left to complete it, or tap each set
              </p>
            )}
          </div>
        </Collapsible>

        <Collapsible open={!isActive} id={`${uid}-start`}>
          <div class="flex flex-col gap-3 pt-3">
            <Button size="lg" full onClick={onStart} disabled={startDisabled}>
              Start
            </Button>
            {startDisabled && (
              <p class="text-caption text-text-muted">{startHint ?? 'Updating your block…'}</p>
            )}
            <Button
              variant="ghost"
              full
              {...collapsibleTrigger(previewOpen, listId)}
              onClick={() => setPreviewOpen((v) => !v)}
              onPointerDown={warmUp}
              onFocus={warmUp}
              onMouseEnter={warmUp}
            >
              {previewOpen ? 'Hide exercises' : 'Show exercises'}
              <Icon name="chevron" size={16} class={chevronClass(previewOpen)} />
            </Button>
          </div>
        </Collapsible>

        <Collapsible open={listOpen} id={listId} warm={warm}>
          <div class={`${EXERCISE_LIST_CLASS} pt-3`}>
            {day.exercises.map((exercise, idx) => (
              <ExerciseCard
                key={idx}
                exercise={exercise}
                open={isActive ? focus === idx : undefined}
                onOpen={isActive ? focusHandlers[idx] : undefined}
                checked={isActive && (checked[idx] ?? false)}
                hint={isActive && swipeHint && idx === 0 && checkedCount === 0}
                onToggle={isActive ? rowHandlers[idx]?.toggle : undefined}
                sets={setsConfigs[idx]}
                onHowTo={rowHandlers[idx]?.howTo ?? (() => openHowTo(exercise))}
                onOptions={actions ? rowHandlers[idx]?.options : undefined}
                onUndoSwap={actions ? rowHandlers[idx]?.undoSwap : undefined}
              />
            ))}
          </div>
        </Collapsible>

        <Collapsible open={isActive} id={`${uid}-done`}>
          <div class="mt-3 flex flex-col gap-2 border-t border-border pt-3">
            <Button
              full
              variant={everyDone ? 'success' : 'primary'}
              loading={saving}
              onClick={() => {
                if (checkedCount < total) {
                  if (
                    !confirm(
                      `You have ${total - checkedCount} ${total - checkedCount === 1 ? 'exercise' : 'exercises'} left. Finish early?`,
                    )
                  )
                    return
                }
                onDone()
              }}
            >
              {saving ? 'Saving…' : 'Done'}
            </Button>
            <Button full variant="secondary" onClick={onReset}>
              Cancel
            </Button>
          </div>
        </Collapsible>
      </div>
    </Card>
  )
}

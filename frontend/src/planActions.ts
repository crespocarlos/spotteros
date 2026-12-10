// What an exercise row needs from the app to open its options or undo a swap: the block, a plan
// reload, `handleFailure` and the toast. App provides it once (around the screens and the sheet host);
// the calls themselves stay in the lazy `exerciseApi` chunk.
import { createContext } from 'preact'
import { useMemo, useRef } from 'preact/hooks'
import type { DataFailure } from './data'
import { logger } from './logger'
import { openSheet } from './sheets'
import type { Day, Exercise } from './types'

export interface PlanActions {
  /** `schedule.block_id`; none for a block saved before blocks. */
  blockId: number | undefined
  reloadPlan: () => void
  /** True when the app acted on the failure (a sign-out, a blocked screen). */
  handleFailure: (failure: DataFailure) => boolean
  /** A toast; with `undo`, an Undo offered for a while. */
  notify: (message: string, undo?: () => void) => void
}

export const PlanActionsContext = createContext<PlanActions | null>(null)

type Flash = (message: string, action?: { label: string; run: () => void }, auto?: boolean) => void

/** The actions with stable functions (a row does not render again because App did). */
export const usePlanActions = (
  blockId: number | undefined,
  reloadPlan: () => void,
  handleFailure: (failure: DataFailure) => boolean,
  flash: Flash,
): PlanActions => {
  const latest = useRef({ reloadPlan, handleFailure, flash })
  latest.current = { reloadPlan, handleFailure, flash }
  return useMemo(
    () => ({
      blockId,
      reloadPlan: () => latest.current.reloadPlan(),
      handleFailure: (failure) => latest.current.handleFailure(failure),
      notify: (message, undo) =>
        undo
          ? latest.current.flash(message, { label: 'Undo', run: undo }, true)
          : latest.current.flash(message),
    }),
    [blockId],
  )
}

/** Open the options sheet of an exercise of `day`; `swapLocked` says why Swap is off, if it is. */
export const openExerciseOptions = (
  actions: PlanActions,
  exercise: Exercise,
  day: Pick<Day, 'exercises'>,
  swapLocked: string | null,
): void =>
  openSheet('exerciseOptions', {
    exercise,
    blockId: actions.blockId,
    dayIds: day.exercises.flatMap((e) => (e.id ? [e.id] : [])),
    swapLocked,
    onChanged: actions.reloadPlan,
    onFailure: actions.handleFailure,
    onNotice: actions.notify,
  })

/**
 * An undo refused because another slot of the day holds the exercise it would bring back: the one
 * the row replaced, or the row itself when the Undo is the toast's of a swap just made from it.
 */
export const undoRefusedText = (exercise: Exercise): string =>
  `Couldn't undo the swap: ${exercise.swappedFrom?.name ?? exercise.name} is already in this workout.`

/** End the swap of a swapped row; the plan reloads, or a message says nothing changed. */
export const undoSwap = async (actions: PlanActions, exercise: Exercise): Promise<void> => {
  const { blockId } = actions
  const { day_index, slot_index } = exercise
  if (blockId === undefined || day_index === undefined || slot_index === undefined) return
  try {
    const { exerciseApi } = await import('./exerciseApi')
    const res = await exerciseApi.unswapExercise({ block_id: blockId, day_index, slot_index })
    if (res.ok && res.data.done) {
      actions.reloadPlan()
      return
    }
    if (!res.ok && actions.handleFailure(res.error)) return
    if (res.ok && !res.data.done && res.data.reason === 'already_on_day') {
      actions.notify(undoRefusedText(exercise))
      return
    }
    actions.notify("Couldn't undo the swap. Nothing changed.")
    if (res.ok && !res.data.done && res.data.reason === 'stale_block') actions.reloadPlan()
  } catch (error) {
    logger.warn('unswap', error)
    actions.notify("Couldn't undo the swap. Nothing changed.")
  }
}

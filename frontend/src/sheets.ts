// The one sheet the app shows at a time. Screens call `openSheet(id, props)`; `SheetHost` (rendered
// once in App) draws the slot registered for that id inside a single dialog. A slot is content only:
// the host owns the dialog, its history entry and a stable `onClose`.
import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import type { DataFailure } from './data'
import type { CoachInputs, Day, Exercise, SetRow } from './types'
import { updateGate } from './updateGate'
import type { LoadSuggestion } from './utils/progression'

/** The account sheet's content: Settings, "Export my data", "Import workouts" or "Delete my account". */
export type AccountMode = 'export' | 'import' | 'delete'

/** What each slot receives. A new id needs a slot in `components/sheetSlots.tsx`: its map is total, so a missing one is a type error. */
export interface SheetProps {
  brief: { day: Day }
  /** "How to" on an exercise row: the guidance, with a fallback to its cues. */
  guidance: {
    exercise: Exercise
    /** "Feedback" under the how-to: replaces this sheet with the exercise's Feedback. Absent: no button. */
    onOptions?: (() => void) | undefined
  }
  /** The value pill of an exercise card: large weight and reps steppers, the target and last time. */
  setEditor: {
    exercise: Exercise
    storageKey: string
    rowKey: string
    last: readonly SetRow[] | undefined
    suggestion?: LoadSuggestion | undefined
  }
  /** "Feedback" on an exercise: swap it for the rest of the block, rate it, or never again. */
  exerciseOptions: {
    exercise: Exercise
    /** `schedule.block_id`; none for a block saved before blocks (no swap then). */
    blockId: number | undefined
    /** The ids of the day's exercises: an option already on the day is not offered. */
    dayIds: readonly string[]
    /** Why Swap is off (the exercise has state in the workout in progress), or null. */
    swapLocked: string | null
    /** Reload the plan (after a swap, an undo, or a refusal because the block changed). */
    onChanged: () => void
    /** `handleFailure`: true when the app has acted on the failure. */
    onFailure: (failure: DataFailure) => boolean
    /** A toast, with an Undo when given. */
    onNotice: (message: string, undo?: () => void) => void
  }
  /** Back during a workout: nothing is cleared until one of these is chosen. */
  endWorkout: { onSave: () => void; onDiscard: () => void }
  /** The header avatar: preferences, privacy, help, sign out and the version. */
  settings: {
    name: string
    email: string
    onPreferences: () => void
    onPrivacy: () => void
    /** Opens `#/admin`; the row shows only for an admin (the database says so). */
    onAdmin: () => void
    onAccount: (mode: AccountMode) => void
    onExcluded: () => void
    onSignOut: () => void
  }
  /** Settings, "Excluded exercises": the exercises left out of every next block, each with Restore. */
  excludedExercises: {
    /** `handleFailure`: true when the app has acted on the failure. */
    onFailure: (failure: DataFailure) => boolean
  }
  /** Settings, "Export my data", "Import workouts" and "Delete my account". */
  account: {
    mode: AccountMode
    onSignOut: () => void
    onFailure: (failure: DataFailure) => void
    /** After an import added workouts: read the history again. */
    onImported: () => void
  }
  /** Plan, "Ask for a new block": the reason picker and the budget left, or the pending request. */
  newBlock: {
    /** `handleFailure`: true when the app has acted on the failure. */
    onFailure: (failure: DataFailure) => boolean
  }
  /** Plan, "What the coach used for this block": the summary the coach stored on the schedule. */
  coachInputs: { inputs: CoachInputs }
  /** A workout whose timer is older than 8 hours. */
  staleWorkout: {
    dayTitle: string
    startedAt: number
    onResume: () => void
    onDiscard: () => void
  }
  /** Just after Done: the summary and the effort rating of the session that was saved. */
  effort: {
    sessionId: number
    /**
     * `label` replaces "Workout logged" when a past workout is rated from the history; `records` names the
     * exercises that set a personal record.
     */
    summary: { minutes: number; done: number; total: number; label?: string; records?: string[] }
    onRate: (id: number, effort: number | null) => void
  }
}

export type SheetId = keyof SheetProps

/** The id of the open sheet's title: every slot's heading carries it and the dialog is named by it. */
export const SHEET_TITLE_ID = 'sheet-title'

export interface Slot<K extends SheetId> {
  render: (props: SheetProps[K], close: () => void) => JSX.Element
  /** Replaces the standard padded panel classes (a sheet that must scroll its own body). */
  panelClass?: string
}

export type OpenSheet = { [K in SheetId]: { id: K; props: SheetProps[K] } }[SheetId]

let current: OpenSheet | null = null
let onDismiss: (() => void) | undefined
const listeners = new Set<() => void>()
const emit = (): void => {
  // A new version never reloads the page under an open sheet (updateGate.ts).
  updateGate.setSheetOpen(current !== null)
  for (const l of listeners) l()
}

/** Show a slot. `dismiss` runs when the person closes the sheet without choosing an action. */
export const openSheet = <K extends SheetId>(
  id: K,
  props: SheetProps[K],
  dismiss?: () => void,
): void => {
  current = { id, props } as OpenSheet
  onDismiss = dismiss
  emit()
}

/** Close from inside a slot (an action was chosen). */
export const closeSheet = (): void => {
  if (current === null) return
  current = null
  onDismiss = undefined
  emit()
}

/** Close by backdrop, Escape or Back. The stable `onClose` of the host's dialog. */
export const dismissSheet = (): void => {
  const run = onDismiss
  closeSheet()
  run?.()
}

export const useOpenSheet = (): OpenSheet | null => {
  const [, setTick] = useState(0)
  useEffect(() => {
    const l = (): void => setTick((n) => n + 1)
    listeners.add(l)
    // Something may have opened between render and subscribe.
    l()
    return () => {
      listeners.delete(l)
    }
  }, [])
  return current
}

/** Tests only. */
export const resetSheets = (): void => {
  current = null
  onDismiss = undefined
  emit()
}

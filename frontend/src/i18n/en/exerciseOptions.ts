// The Feedback of one exercise (Swap, Rate, Never again) and Settings' "Excluded exercises"
// (`ExerciseOptionsSheet`, a lazy chunk). Exercise names and muscles are the coach's data.
import type { Exclusion, ReasonCode, Refusal } from '../../exerciseApi.ts'
import type { Exercise } from '../../types.ts'

/** The unresolved name's reason, shared by Swap and Rate. */
const NOT_IN_LIST = "This exercise isn't in the coach's list"

export const reasons = {
  hurts: 'Hurts',
  no_equipment: 'No equipment',
  too_hard: 'Too hard',
  too_easy: 'Too easy',
  dont_like: "Don't like it",
  unclear: 'Unclear',
} satisfies Record<ReasonCode, string>
/** The ratings. */
export const ratingGood = 'Good'
export const ratingOk = 'OK'
export const ratingNotForMe = 'Not for me'
export const refusals = {
  stale_block: 'Your plan has changed. Loading the new one.',
  excluded: 'That exercise is left out of your plan.',
  already_on_day: 'That exercise is already in this workout.',
  note_too_long: 'The note is too long: 500 characters at most.',
  unknown_exercise: 'You can rate this or leave it out once your plan gets its daily update.',
} satisfies Partial<Record<Refusal, string>>
export const refusedOther = 'That is not available any more. Nothing changed.'
/** Why an alternative is offered (`match`, written by the coach). */
export const match = {
  movement: 'Same movement',
  muscle: 'Same muscles',
} satisfies Record<NonNullable<Exercise['match']>, string>
export const offline = 'No connection. Nothing changed.'
export const saveFailed = "Couldn't save that. Nothing changed: try again."
export const noSwapLeft = 'There is no other exercise to swap to in this block.'
export const swapped = (name: string) => `Swapped for ${name}`
export const noteSaved = 'Note saved.'
export const saved = 'Saved.'
export const rateFailed = "Couldn't save. Try again."
export const swapNoteNotInList = `${NOT_IN_LIST}, so it has no alternatives.`
export const swapNoteNotReady = "Alternatives aren't ready for this block yet."
export const swapNoteNothingFits = 'Nothing else fits this slot right now.'
export const feedback = 'Feedback'
export const swappedFrom = (name: string) => `Swapped from ${name}`
export const undoSwap = 'Undo swap'
export const swapTitle = 'Swap for the rest of this block'
export const rateTitle = 'How was it?'
export const cannotRate = `${NOT_IN_LIST}, so it can't be rated or left out.`
export const anythingToAdd = 'Anything to add? (optional)'
/** After "it hurts": "Squat is left out from your next block." and why it cannot be swapped, if it cannot. */
export const leftOutNow = (name: string, whyNoSwap: string | null) =>
  `${name} is left out from your next block.${whyNoSwap ? ` ${whyNoSwap}` : ''}`
export const swapNow = 'Swap now'
export const noteLabel = 'Note for your coach (optional)'
export const saveNote = 'Save note'
export const neverAgain = 'Never again'
export const leftOut = 'Left out from your next block. Restore it in Settings.'
/** The confirmation of Never again. */
export const confirmLeaveOut = (name: string, whyNoSwap: string | null) =>
  `${name} will be left out from your next block. ${
    whyNoSwap ? `This block keeps it. ${whyNoSwap}` : 'This block keeps it unless you swap it.'
  }`
export const swapItNow = 'Swap it now'
export const leaveOut = 'Leave it out from my next block'
export const cancel = 'Cancel'

export const excludedTitle = 'Excluded exercises'
export const excludedIntro = 'Your next blocks leave these out. Restore one to let it come back.'
export const excludedReasons = {
  asked: 'You chose Never again',
  hurts: 'You said it hurts',
} satisfies Record<Exclusion['reason'], string>
export const excludedRestored = (name: string) => `${name} can come back from your next block.`
export const excludedRestoreFailed = "Couldn't restore it. Nothing changed: try again."
export const excludedLoadFailed = "Couldn't load your excluded exercises."
export const excludedTryAgain = 'Try again'
export const excludedLoading = 'Loading…'
export const excludedEmpty =
  'No excluded exercises. To leave one out, open its Feedback and choose Never again.'
export const excludedRestore = 'Restore'
export const excludedRestoreFor = (name: string) => `Restore ${name}`
export const excludedClose = 'Close'

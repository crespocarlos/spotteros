// The words of the lazy screens a workout or its error path may open with no connection: the set editor, the "How
// to" sheet, an exercise's Feedback, Plan's coach note, the weight unit setting, the crash screen and the late-block
// card. One shared lazy chunk (`i18n-session`), precached (offline-chunks.json). Exercise names, muscles and
// guidance are the coach's data. One export per message: `import * as session` (docs/i18n.md).
import type { Exclusion, ReasonCode, Refusal } from '../../exerciseApi.ts'
import type { Exercise } from '../../types.ts'

// ---------- the set editor (`SetEditorSheet`): the sets panel and the plate line ----------

/** Under the steppers. */
export const unconfirmedOnly = 'These numbers are used for the sets you have not confirmed yet.'
export const done = 'Done'
/** The section's name: "Weight and reps for Squat". */
export const panel = (name: string) => `Weight and reps for ${name}`
/** What a stepper changes, as its buttons name it: data, looked up by the stepper's `what`. */
export const stepperWhat = { weight: 'weight', reps: 'reps', seconds: 'seconds' }
export const stepperDecrease = (what: string, who: string) => `Decrease ${what} for ${who}`
export const stepperIncrease = (what: string, who: string) => `Increase ${what} for ${who}`
/** The input's name: "Weight in kg for Squat". */
export const stepperInput = (label: string, who: string) => `${label} for ${who}`
/** The label over the weight stepper: "Weight (kg)". */
export const stepperWeight = (unit: string) => `Weight (${unit})`
export const stepperWeightIn = (unit: string) => `Weight in ${unit}`
export const stepperSeconds = 'Seconds'
export const stepperReps = 'Reps'
export const addWeight = 'Add weight'
export const removeWeight = 'Remove weight'
/** "Suggested weight 62.5 kg · Same weight: aim for 8 reps". */
export const suggested = (weight: string, reason: string) =>
  `Suggested weight ${weight} · ${reason}`
/** Before last time, with its separator. */
export const target = (target: string) => `Target ${target} · `
export const lastTime = (summary: string) => `Last time: ${summary}`
export const firstTime = 'First time: no history yet'
export const editSet = 'Edit a set'
export const doneEditing = 'Done editing'
/** The heading of a confirmed set: "Set 2". */
export const setNumber = (n: number) => `Set ${n}`
/** Who a confirmed set's steppers are for: "Squat, set 2". */
export const setOf = (name: string, n: number) => `${name}, set ${n}`
// The plate line for a barbell exercise.

/** "Lighter than the bar (20 kg)". */
export const platesBelowBar = (bar: string) => `Lighter than the bar (${bar})`
/** "Per side: 25 + 15 kg · bar 20 kg". */
export const platesExact = (plates: string, bar: string) => `Per side: ${plates} · bar ${bar}`
/** "Bar only (20 kg)". */
export const platesBarOnly = (bar: string) => `Bar only (${bar})`
/** "Closest: 60 kg · per side: 20 kg". */
export const platesClosest = (total: string, plates: string) =>
  `Closest: ${total} · per side: ${plates}`
/** "Closest: 20 kg · bar only". */
export const platesClosestBar = (total: string) => `Closest: ${total} · bar only`

// ---------- the "How to" sheet (`GuidanceSheet`) ----------

export const draft =
  'Written by the app, not yet checked by a coach. Stop and ask someone in the gym if you are unsure.'
export const loading = 'Loading how to…'
/** One line about why the full text is missing, above the cues that stand in for it. */
export const unavailable = {
  offline: 'The full how-to needs a connection the first time. Showing the cues for now.',
  missing: 'The full how-to is not available yet for this exercise. Showing its cues.',
}
export const feedback = 'Feedback'
export const close = 'Close'
export const sectionsVideo = 'Video'
export const sectionsEquipment = 'Equipment'
export const sectionsCues = 'Cues'
export const sectionsMuscles = 'Muscles worked'
export const sectionsAlternatives = 'Alternatives'
export const sectionsFindIt = 'Where to find it'
export const sectionsSetUp = 'Set up'
export const sectionsSteps = 'Steps'
export const sectionsMistakes = 'Common mistakes'
export const sectionsBreathing = 'Breathing'
export const sectionsSafety = 'Safety'
/** Between the primary and the secondary muscles. */
export const musclesThen = ', then '
export const alternativesHelp = 'These train similar muscles in a different way.'
export const checkGym = 'Check this against your gym'
/** "Equipment: Cable machine". */
export const equipmentLine = (machine: string) => `Equipment: ${machine}`
/** The player's title: "Squat: How to squat". */
export const videoTitle = (name: string, video: string) => `${name}: ${video}`
export const videoPrivacy = 'Playing loads YouTube, which may set cookies and see your IP address.'
export const videoPlay = 'Play video'
export const videoOpen = 'Open on YouTube'
export const videoOpenUnchecked = 'Open on YouTube (not checked)'
export const videoSearch = 'Search YouTube'
export const videoSearchNote = (query: string) =>
  `This is a search for “${query}”, not a checked video.`

// ---------- an exercise's Feedback (Swap, Rate, Never again) and Settings' "Excluded exercises" ----------
// (`ExerciseOptionsSheet`). Its Feedback title is `feedback` above.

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
export const exerciseOptionsSaveFailed = "Couldn't save that. Nothing changed: try again."
export const noSwapLeft = 'There is no other exercise to swap to in this block.'
export const swapped = (name: string) => `Swapped for ${name}`
export const noteSaved = 'Note saved.'
export const saved = 'Saved.'
export const rateFailed = "Couldn't save. Try again."
export const swapNoteNotInList = `${NOT_IN_LIST}, so it has no alternatives.`
export const swapNoteNotReady = "Alternatives aren't ready for this block yet."
export const swapNoteNothingFits = 'Nothing else fits this slot right now.'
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

// ---------- Plan's card of what the coach wrote for the block (`CoachNoteBody`) ----------

export const coachNoteTitle = "Coach's note"
export const showLess = 'Show less'
export const showAll = (n: number) => `Show all ${n}`

// ---------- the weight unit setting (`WeightUnitField`) ----------

export const label = 'Weight unit'
export const hint = 'Your sets are saved the same way; only what you see and type changes.'
export const kg = 'Kilograms (kg)'
export const lb = 'Pounds (lb)'
export const weightUnitSaveFailed =
  "Couldn't save your weight unit. Check your connection and try again."

// ---------- the crash screen (`Crash`); its Reload button is `app.reload` ----------

export const crashTitle = 'Something went wrong.'
export const startFresh = 'Sign out and start fresh'
export const confirmFresh = 'Yes, sign out and clear this device'
/** The support email's subject (after the app's name). */
export const subject = 'The app stopped working'
/** `address`: the support address, or null when the build has none. */
export const crashBody = (address: string | null) =>
  `Reload the app to carry on. Everything you already saved is safe. ${
    address
      ? `If it keeps happening, write to ${address}.`
      : 'If it keeps happening, ask the person who invited you.'
  }`
export const freshWarning =
  'This signs you out and removes what this device stored for you: a workout you had not saved yet is lost. Tap again to go ahead.'

// ---------- the card that says the next block is late (`PlanOverdueBody`) ----------

export const planOverdueTitle = 'Your next block is late'
/** `ago` is a plain-words time (`relativeDay`): "3 days ago". */
export const planOverdueBody = (ago: string) =>
  `Your block ended ${ago} and the next one has not arrived yet. You can keep training: the workouts of this block repeat until the new one is ready.`
/** The subject of the email the support link starts (after the app's name). */
export const supportSubject = 'My next block is late'
export const emailSupport = 'Email support'

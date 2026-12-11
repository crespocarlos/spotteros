// The words of the precached lazy screens, which open with no connection: the set editor, the "How to" sheet, an
// exercise's Feedback, Plan's coach note, the weight unit setting, the crash screen, the late-block card, the
// sign-in screen, the Settings sheet and the effort prompt, plus the disclaimer several lazy screens show. One
// shared lazy chunk (`i18n-session`), precached (offline-chunks.json). Exercise names, muscles and guidance are the
// coach's data. One export per message: `import * as session` (docs/i18n.md).
import { brand } from '../../brand.ts'
import type { Exclusion, ReasonCode, Refusal } from '../../exerciseApi.ts'
import type { Exercise } from '../../types.ts'
import { plural } from '../format.ts'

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
export const guidanceLoading = 'Loading how to…'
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
export const exerciseOptionsOffline = 'No connection. Nothing changed.'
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

// ---------- the sign-in screen (`AuthGate`); the disclaimer under it is `disclaimer` below ----------
export const intro =
  'A training plan built around your goals, equipment and schedule: a new four-week block every month, and your workouts tracked in one place.'
export const inviteOnly = 'Invite-only. Sign in with the email address you were invited with.'
export const haveInvite = 'I have an invite code'
export const inviteLabel = 'Invite code'
/** The code's shape in the empty field. */
export const invitePlaceholder = 'xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx'
export const inviteHint = 'New here? Enter the code you were given, then sign in below.'
/** Between the Google button and the email form. */
export const or = 'or'
export const email = 'Email'
export const emailMe = 'Email me a code'
export const sending = 'Sending…'
export const sentCode = (length: number, email: string) =>
  `We sent a ${length}-digit code to ${email}.`
export const code = 'Code'
export const verify = 'Verify'
export const checking = 'Checking…'
export const resendIn = (seconds: number) => `Send a new code in ${seconds} s`
export const resend = 'Send a new code'
export const canResend = 'You can ask for a new code.'
export const newCodeSent = 'A new code is on its way.'
export const otherEmail = 'Use another email'
export const acceptNotice = 'By continuing you accept the privacy notice.'
export const enterCode = (length: number) => `Enter the ${length}-digit code from the email.`
// Errors. Only these sentences are shown: the provider's own message is read to pick one, never displayed.
export const tooManyCodes = 'Too many tries. Wait a minute, then ask for a new code.'
export const codeWrong = 'That code is wrong or has expired. Check it, or ask for a new one.'
export const authOffline = "Can't reach the server. Check your connection and try again."
export const codeFailed = 'That code did not work. Check it, or ask for a new one.'
export const notInvited =
  'That address is not on the invite list. Use the email you were invited with.'
export const tooManyEmails = 'Too many emails. Wait a minute, then try again.'
export const sendFailed = 'Could not send the code. Check the address and try again.'
export const googleFailed = 'Google sign-in did not work. Try again, or use an email code.'
export const googleUnavailable = 'Google sign-in is unavailable. Use an email code instead.'
/** The sign-up hook refused a new account: the address is not on the list and holds no reservation. */
export const inviteRequired =
  'This app is invite-only. Enter your invite code above, then sign in again.'

// ---------- the Settings sheet (`SettingsSheet`): its rows, the glossary and the version line ----------
// Loading and Privacy are app.ts's. Sign out is also the waiting screen's (`PreferencesHolding`).
export const signOut = 'Sign out'
export const preferences = 'Preferences'
export const excluded = 'Excluded exercises'
export const admin = 'Admin'
export const exportData = 'Export my data'
export const importWorkouts = 'Import workouts'
export const help = 'Help and glossary'
export const deleteAccount = 'Delete my account'
export const version = (version: string) => `Version ${version}`
/** One term per concept, the same words the screens use (docs/ux/glossary.md). Data: drawn as a list. */
export const glossary: [term: string, meaning: string][] = [
  [
    'Block',
    'Your workouts for a few weeks, ending in a lighter week. A new block is made when it ends.',
  ],
  ['Workout', 'One training day of the block: a list of exercises you do in one visit.'],
  ['Exercise', 'One movement in a workout, such as a squat or a row.'],
  ['Set', 'A group of repetitions done without a break.'],
  ['Sets × reps', '"3 × 8" means 3 sets of 8 repetitions each.'],
  ['Effort', 'How hard a workout felt, from 1 (easy) to 5 (max). It shapes your next block.'],
  ['Rest', 'The pause between sets. The timer starts when you complete an exercise.'],
]

// ---------- after a workout: the effort prompt (`EffortPrompt`) and a new record (`NewRecord`) ----------
/** The effort sheet after Done. */
export const effortLogged = 'Workout logged'
/** " · 45 min", after the lead. */
export const effortMinutes = (n: number) => ` · ${n} min`
/** " · 4/5 exercises". */
export const effortCount = (done: number, total: number) =>
  plural(total, {
    one: ` · ${done}/${total} exercise`,
    other: ` · ${done}/${total} exercises`,
  })
/** "New personal record: Squat, Bench". */
export const effortRecords = (lead: string, names: string) => `${lead}: ${names}`
export const effortTitle = 'How was that workout?'
export const effortHelp =
  'Effort is how hard the workout felt: 1 is easy, 5 is as hard as you can go.'
/** The five ratings, easiest first. */
export const effortLabels = ['Easy', 'Light', 'Moderate', 'Hard', 'Max'] as const
/** The marker on an exercise row whose confirmed sets beat every earlier workout (glossary: personal record). */
export const prMark = 'PR'
/** Its accessible name, and the lead of the line in the summary after Done. */
export const newPr = 'New personal record'
/** The "PR" mark's name for a screen reader: "New personal record: about 100 kg for one rep". */
export const prSpoken = (lead: string, weight: string) => `${lead}: about ${weight} for one rep`

// ---------- shared by lazy screens: the disclaimer (sign-in, terms gate, first-run form) and a required field ----------
// The disclaimer is part of the accepted terms (docs/i18n.md).
/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const disclaimer = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`
/** After a label: the field must be filled in. */
export const required = '(required)'

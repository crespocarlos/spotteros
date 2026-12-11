// Every word of the entry: the shell, the shared words and calendar names, sign-in, Today and the workout, the
// Plan tab and Settings. A lazy chunk may import this file at no cost; its own words live in its group's file.
// One export per message, read as `import * as app from '../i18n/en/app'`: the bundler turns `app.disclaimer`
// into a plain local, so no key name reaches the bundle (docs/i18n.md).
import { brand } from '../../brand.ts'
import type { WeekAdjustment } from '../../utils/weekAdjust.ts'
import { plural } from '../format.ts'

// ---------- the shell: the tabs, page and sheet chrome, the shared controls of `ui/`, the status screens ----------

// The actions and states every screen shares: one message each, wherever it shows.
export const loading = 'Loading…'
export const retry = 'Retry'
export const reload = 'Reload'
export const tryAgain = 'Try again'
export const checkAgain = 'Check again'
export const signOut = 'Sign out'
export const close = 'Close'
/** After a label: the field must be filled in. */
export const required = '(required)'
export const back = 'Back'
/** The Back button's accessible name; `place` is one of the `place*` words. */
export const backTo = (place: string) => `Back to ${place}`
/** Where Back goes, in the words of `backTo`. */
export const placeWorkouts = 'workouts'
export const placeWaitingScreen = 'the waiting screen'
export const placeSignIn = 'sign in'
/** A lazy part of the screen that could not be fetched (`lazyComponent`). */
export const partNotLoaded = 'This part could not be loaded.'
/** When even the crash screen could not be loaded. */
export const crashFallback = 'Something went wrong. Reload the app to carry on.'
/** The tab names, by route. */
export const tabNames = { today: 'Today', plan: 'Plan', progress: 'Progress' }
/** The tab bar's accessible name. */
export const tabsLabel = 'Main'
export const settings = 'Settings'
/** The privacy page's title, and the link to it from Settings and the sign-in screen. */
export const privacy = 'Privacy'
export const swapsFailed = "Couldn't load your swaps"
/** The link at the foot of a status screen. */
export const emailSupport = 'Email support'
export const otherAccount = 'Use a different account'
export const signedInAs = (email: string) => `Signed in as ${email}`

// Retry screens. A `*Subject` is the support email's subject (after the app's name).
export const authUnavailableTitle = 'Sign-in is unavailable.'
export const authUnavailableBody =
  'Sign-in is having trouble right now. You are still signed in — try again in a moment.'
export const authUnavailableSubject = 'Sign-in trouble'
export const connectionErrorTitle = "Can't reach the server."
export const connectionErrorBody = "Couldn't connect — check your connection and try again."
export const connectionErrorSubject = 'Connection problem'
export const preferencesErrorTitle = 'Your preferences did not load.'
export const preferencesErrorBody = "Couldn't load your preferences."
export const preferencesErrorSubject = 'Preferences did not load'

// The person is signed in but may not use the app.
export const conflictMessage = 'This email is already linked to a different sign-in method.'
export const conflictNextWithGoogle =
  'Sign out, then sign in the way you did the first time: with Google, or with an email code.'
export const conflictNext = 'Sign out, then sign in with an email code.'
export const conflictSubject = 'Sign-in conflict'
export const notVerifiedMessage = 'Your email address has not been confirmed yet.'
export const notVerifiedNext =
  'Open the confirmation email we sent and follow its link, or sign out and sign in with an email code.'
export const notVerifiedSubject = 'Email not confirmed'
export const notEnrolledMessage = `This email address isn't on the list for ${brand.name}.`
export const notEnrolledNext = `${brand.name} is invite-only. Have an invite code? Enter it below. If not, ask the person who invited you to add this address, or sign in with the address they invited.`
export const notEnrolledSubject = 'Access request'
export const haveInviteCode = 'Have an invite code?'
export const removedMessage = 'This account has been deactivated.'
export const removedNext = 'If you would like to come back, email us and we will take a look.'
export const removedSubject = 'Account deactivated'

// The profile is saved and the first block is not ready (or generation went wrong).
export const holdingPostGeneration = "We're building your first block."
export const holdingWaiting = 'Your answers are saved and your first block is being prepared.'
export const holdingEscalatedTimeout = 'Your block is taking longer than expected.'
export const holdingError = 'There was a problem building your block.'
export const editAnswers = 'Edit my answers'
export const holdingSubject = 'First block'
export const holdingEmailUs = 'Email us and we will sort it out.'
export const holdingUnreachable = "Can't reach the server, trying again."
export const holdingChecksItself =
  'This page checks by itself. You can close the app and come back.'

// The block could not be shown.
export const scheduleErrorSubject = 'Block problem'
export const loadFailedMessage = "Couldn't load your block."
export const loadFailedNext = 'Check your connection, then tap Retry.'
export const notReadyMessage = "Your block isn't ready yet. Check back in a few minutes."
export const notReadyNext =
  'New blocks are built once a day, in the morning (UTC). Tap Check again later.'
export const emptyBlockMessage = 'Your current block has no workouts.'
export const emptyBlockNext = 'Tap Reload. If it is still empty, email us.'
export const tooNewMessage = "This version of the app can't show your block."
export const tooNewNext =
  'Your block was made for a newer version. Tap Reload to update the app. If this screen comes back, email us.'

// ---------- words used on more than one screen, and the calendar and unit words the formatters use ----------

/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const disclaimer = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`
/** Beside every note the coach wrote. */
export const coachDisclaimer = 'General training guidance, not medical advice.'
/** The marker on an exercise row whose confirmed sets beat every earlier workout (glossary: personal record). */
export const prMark = 'PR'
/** Its accessible name, and the lead of the line in the summary after Done. */
export const newPr = 'New personal record'
/**
 * What the waiting screen says about how long the first block takes. True with and without the optional
 * first-block run (COACH_FIRST_BLOCK_RUN, docs/coach.md "First block"): the build cannot know which is on.
 */
export const holdingUsualWait = 'Your first block usually arrives within a day.'
/** Under the week line on Today and Plan, when this week's sets were adjusted from last week (`utils/weekAdjust.ts`). */
export const weekAdjust: Record<Exclude<WeekAdjustment, 'none'>, string> = {
  fewer: 'This week: one set fewer on exercises with 3 or more sets. Last week felt hard.',
  unfinished:
    'This week: one set fewer on exercises with 3 or more sets. Last week, some exercises were left undone.',
  more: "This week: one more set on each workout's first exercise. Last week felt easy.",
}

/** January first. */
export const months = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const
export const monthsLong = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const
/** Sunday first, as `Date.getUTCDay()` counts. */
export const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const
/** "Jun 1". */
export const monthDay = (month: string, day: number) => `${month} ${day}`
/** "9 Nov". */
export const dayMonth = (day: number, month: string) => `${day} ${month}`
/** "Thu 26 Nov": `date` is a `dayMonth`. */
export const weekdayDate = (weekday: string, date: string) => `${weekday} ${date}`
/** "June 2026". */
export const monthYear = (month: string, year: number) => `${month} ${year}`

// How long ago a day was (`relativeDay`, utils/dates.ts).
export const never = 'never'
export const today = 'today'
export const yesterday = 'yesterday'
/** 2 to 13 days. */
export const daysAgo = (days: number) => `${days} days ago`
/** 2 to 9 weeks. */
export const weeksAgo = (weeks: number) => `${weeks} weeks ago`
/** 2 months or more. */
export const monthsAgo = (months: number) => `${months} months ago`

/** A weight unit in words, for a screen reader and a chart summary. The symbols (kg, lb) are not translated. */
export const unitNames = { kg: 'kilograms', lb: 'pounds' }

// ---------- the sign-in screen (`AuthGate`); the disclaimer under it is `disclaimer` above ----------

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
export const offline = "Can't reach the server. Check your connection and try again."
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

// ---------- Today and the workout in progress ----------
// The day cards, the exercise rows, the set circles, the rest and timer bars, the end-of-workout sheets and the
// save messages. In the entry: a workout runs offline.

/** The banner shown once, the first time a new block is open. */
export const newBlockTitle = 'Your new block is ready'
export const newBlockBody = (block: string) =>
  `${block} has fresh workouts. Have a look at the plan before you start.`
export const newBlockSeePlan = 'See the plan'
/** The actions several controls share: the new-block banner, the rest bar and the toast dismiss; the toasts of
 * Today and a swap undo; the rest bar and the effort sheet skip. */
export const dismiss = 'Dismiss'
export const undo = 'Undo'
export const skip = 'Skip'
/** Why Start waits. */
export const updatingBlock = 'Updating your block…'
export const loadingHistory = 'Loading your history…'
/** The date range of the block in the header: "Jun 1 → Jun 28". */
export const dateRange = (from: string, to: string) => `${from} → ${to}`

export const dayStart = 'Start'
export const dayExercises = (n: number) =>
  plural(n, { one: `${n} exercise`, other: `${n} exercises` })
/** A compact row's line: "5 exercises · 3 days ago". */
export const dayRowLine = (exerciseCount: string, last: string) => `${exerciseCount} · ${last}`
/** The same when the history could not be read. */
export const dayRowLineUnknown = (exerciseCount: string) => `${exerciseCount} · —`
export const dayNotDoneYet = 'not done yet'
export const dayInProgress = 'Workout in progress'
export const dayNextUp = 'Next up'
/** "5 exercises · about 45 min". */
export const dayFacts = (exerciseCount: string, minutes: number) =>
  `${exerciseCount} · about ${minutes} min`
export const dayProgress = 'Progress'
export const daySetsReps = 'Each exercise shows sets × reps: 4 × 8 is 4 sets of 8 repetitions.'
export const daySwipeHint = 'Swipe a row left to complete it, or tap each set'
export const dayShowExercises = 'Show exercises'
export const dayHideExercises = 'Hide exercises'
export const dayFinishEarly = (left: number) =>
  plural(left, {
    one: `You have ${left} exercise left. Finish early?`,
    other: `You have ${left} exercises left. Finish early?`,
  })
export const daySaving = 'Saving…'
export const dayDone = 'Done'
export const dayCancel = 'Cancel'
/** The toast after an undo took back more than one set. */
export const daySetsCleared = (n: number) => `${n} sets cleared`
/** The toast after a swipe confirmed sets. */
export const daySetsConfirmed = (n: number) =>
  plural(n, { one: `${n} set confirmed`, other: `${n} sets confirmed` })
export const daySwapLocked = 'You have started this exercise. Undo its sets to swap it.'

/** The status line of a day (`dayStatusLine`). */
export const statusNotDoneYet = 'Not done yet this block'
export const statusLastDone = (when: string) => `Last done ${when}`
/** Follows `lastDone`, with its separator. */
export const statusTimesThisBlock = (n: number) =>
  plural(n, { one: ` · ${n} time this block`, other: ` · ${n} times this block` })

export const exerciseFeedback = 'Feedback'
export const exerciseFeedbackFor = (name: string) => `Feedback: ${name}`
export const exerciseHowTo = 'How to'
export const exerciseHowToFor = (name: string) => `How to: ${name}`
/** "2 of 4 sets done", for a screen reader. */
export const exerciseProgress = (done: number, count: number) => `${done} of ${count} sets done`
/** For a screen reader, after the prescription of a done row. */
export const exerciseDone = (sets: number) => `Done, ${sets} sets`
export const exerciseRest = (rest: string) => `${rest} rest`
/** The same, read after the prescription. */
export const exerciseRestSpoken = (rest: string) => `, ${rest} rest`
export const exerciseSwappedFrom = (name: string) => `Swapped from ${name}`
export const exerciseUndoSwap = (name: string) => `Undo swap: back to ${name}`
export const exerciseWeightAndReps = (name: string, value: string) =>
  `Weight and reps for ${name}: ${value}`

/** The set circles' names, for a screen reader. */
export const circlesUndo = (set: number, name: string) => `Undo set ${set} for ${name}`
export const circlesUndoWithLater = (set: number, name: string) =>
  `Undo set ${set} for ${name} and the sets after it`
export const circlesConfirm = (set: number, count: number, name: string, value: string) =>
  `Confirm set ${set} of ${count} for ${name}: ${value}`
export const circlesLater = (set: number, count: number, name: string, next: number) =>
  `Set ${set} of ${count} for ${name}, confirm set ${next} first`

/** The prescription (`utils/prescription.ts`). */
export const prescriptionSeconds = ' s'
export const prescriptionMinutes = ' min'
/** "4 sets", when there are no reps to show. */
export const prescriptionSets = (n: number) => `${n} sets`
/** "4 sets", "1 set", in words. */
export const prescriptionSetsSpoken = (n: number) =>
  plural(n, { one: `${n} set`, other: `${n} sets` })
/** The unit of a spoken count: `n` picks the form. */
export const prescriptionSecondWord = (n: number) => plural(n, { one: 'second', other: 'seconds' })
export const prescriptionMinuteWord = (n: number) => plural(n, { one: 'minute', other: 'minutes' })
export const prescriptionRepWord = (n: number) => plural(n, { one: 'rep', other: 'reps' })
/** "4 sets of 8 reps". */
export const prescriptionSpoken = (sets: string, reps: number, noun: string) =>
  `${sets} of ${reps} ${noun}`
/** "4 sets of 6 to 8 reps". */
export const prescriptionSpokenRange = (
  sets: string,
  min: number,
  max: number | undefined,
  noun: string,
) => `${sets} of ${min} to ${max} ${noun}`
/** Seconds, short: a rest under two minutes ("90 s"), a hold's value pill and its last time ("45 s"). */
export const seconds = (s: number) => `${s} s`
/** The rest from two minutes: "2 min", "2 min 30 s". */
export const prescriptionRestMinutes = (min: number) => `${min} min`
export const prescriptionRestMinutesSeconds = (min: number, s: number) => `${min} min ${s} s`

/** The value pill and its spoken form (`utils/setEntries.ts`); a hold's pill is `seconds`. */
export const controlReps = (n: number) => `${n} reps`
/** No weight yet on a weight-and-reps exercise: "Add kg · 8 reps". */
export const controlAddWeight = (unit: string, reps: number) => `Add ${unit} · ${reps} reps`
export const controlSecondsSpoken = (s: number) => `${s} seconds`
export const controlBodyweight = 'bodyweight'
/** "60 kilograms, 8 reps". */
export const controlWeightSpoken = (weight: string, reps: number) => `${weight}, ${reps} reps`
/** Last time: "12, 10, 9 reps". */
export const controlLastReps = (reps: string) => `${reps} reps`
export const controlLastBodyweight = 'Bodyweight'
/** A weight and its reps: the value pill "60 kg × 8", a group of last time "60 kg × 8, 8, 7". */
export const weightTimesReps = (weight: string, reps: string) => `${weight} × ${reps}`
/** Between the groups of last time: "60 kg × 8, 8, 7; 55 kg × 6". */
export const controlLastGroupSeparator = '; '
/** The unit after a target: "6–8 reps", "20 s". */
export const controlTargetSeconds = 's'
export const controlTargetMinutes = 'min'
export const controlTargetReps = 'reps'

/** Why the pill starts at the suggested weight (`utils/progression.ts`). */
export const suggestionDeload = (percent: number) => `Deload: ${percent}%`
export const suggestionDeloadSame = 'Deload: same weight'
export const suggestionBackTo = (weight: string) => `Back to ${weight} after the deload`
export const suggestionUp = (added: number, unit: string, max: number, min: number) =>
  `+${added} ${unit}: you hit ${max} reps on every set, now aim for ${min}`
export const suggestionSame = (aim: number) => `Same weight: aim for ${aim} reps`

export const restOver = 'Rest over'
export const restNext = 'Start your next set'
export const restLabel = 'Rest'
export const restAdd = (seconds: number) => `+${seconds} s`

/** The compact timer: "⏱ 12:34". */
export const timer = (elapsed: string) => `⏱ ${elapsed}`

/** Back during a workout. */
export const endTitle = 'End workout?'
export const endBody = 'Save logs what you have finished. Discard throws this workout away.'
export const endResume = 'Resume'
export const endSave = 'Save what I did'
export const endDiscard = 'Discard'
/** A stored workout whose timer started more than 8 hours ago. */
export const staleTitle = 'Resume or discard this workout?'
export const staleBody = (day: string, started: string) =>
  `${day}, started ${started}. Resume restarts the timer from now, so the logged time will be short.`
export const staleToday = (time: string) => `today ${time}`
export const staleYesterday = (time: string) => `yesterday ${time}`
/** The device's own date words, then the time. */
export const staleOther = (date: string, time: string) => `${date} ${time}`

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

/** The save of a finished workout (`useActiveWorkout`); its retry is `app.retry`. */
export const saveWithoutSets = 'Save without sets'
export const saveFailed = 'Failed to save the workout — it is still here'
export const saveConflict = 'This workout could not be saved as is. Save without sets?'
export const saveNotYet = 'Could not save yet — your workout is still here'
export const saveOffline = 'No connection — workout not saved, it is still here'
export const saveEarlierKept = 'Your earlier save was kept'
export const saveSetsLeftOut = 'Workout saved. Some sets could not be saved without a connection.'

/** Undo of a swap (`planActions.ts`): the toast's action is `undo`. Another slot of the day holds the exercise the undo would bring back. */
export const swapUndoRefused = (name: string) =>
  `Couldn't undo the swap: ${name} is already in this workout.`
export const swapUndoFailed = "Couldn't undo the swap. Nothing changed."

/** The "How to" slot while its chunk loads or cannot load. */
export const howToOffline = 'The how-to needs a connection the first time you open it.'

/** The "PR" mark's name for a screen reader: "New personal record: about 100 kg for one rep". */
export const prSpoken = (lead: string, weight: string) => `${lead}: about ${weight} for one rep`

// ---------- the Plan tab, the shell around the tabs (`PlanView`) and the Progress tab's frame ----------

const WEEK_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

/** A block's name on screen: the stored `Workout 7` is "Block 7" (utils/blockLabel.ts). */
export const blockLabel = (n: string | number) => `Block ${n}`

// ---------- the week line (Today and Plan) ----------
export const weekOf = (week: number, weeks: number) => `Week ${week} of ${weeks}`
/** The one sentence a deload week carries, on Today and Plan. */
export const deloadLine = 'Deload week: lighter on purpose, so you recover before the next block.'

// ---------- the Plan tab ----------
export const headlineUpcoming = 'Starts soon'
export const headlineDays = (n: number) => `${n} days`
export const headlineEnded = 'This block has ended'
export const headlineLate = 'The next one is late: see Today'
export const headlineOnItsWay = 'A new one is on its way'
export const headlineDay = (day: number, total: number) => `Day ${day} of ${total}`
export const headlineDaysLeft = (n: number) =>
  plural(n, { one: `${n} day left`, other: `${n} days left` })
/** "Jun 1 → Jun 28 · 4 workouts" (the count is not pluralised). */
export const dates = (from: string, to: string, workouts: number) =>
  `${from} → ${to} · ${workouts} workouts`
export const weeksTitle = (weeks: number) =>
  weeks === 1 ? 'The week' : `The ${WEEK_WORDS[weeks] ?? weeks} weeks`
export const week = (n: number) => `Week ${n}`
export const build = 'Build'
export const deload = 'Deload'
/** Which weeks build up and which are lighter. `lighter` is never empty here. */
export const weeksBuild = (first: number) =>
  first <= 1 ? '' : first === 2 ? 'Week 1 builds up.' : `Weeks 1 to ${first - 1} build up.`
export const weeksLighter = (build: string, lighter: readonly number[]) => {
  const which =
    lighter.length === 1
      ? `Week ${lighter[0]} is`
      : `Weeks ${lighter.slice(0, -1).join(', ')} and ${lighter[lighter.length - 1]} are`
  return `${build} ${which} lighter so you recover before the next block.`.trim()
}
export const workoutsTitle = 'Workouts in this block'
export const startInstead = 'Start this day instead'
export const coachInputs = 'What the coach used for this block'
export const newBlock = 'Ask for a new block'

// ---------- the coach's words ----------
/** Also the day card's link to it. */
export const coachBrief = "Coach's brief"
export const whatChangedTitle = 'What changed and why'
export const whatChangedIntro = (block: string) =>
  `How ${block} differs from your last block, based on how your workouts went.`
export const whatChangedGotIt = 'Got it'

// ---------- the shell (PlanView) ----------
export const refreshFailed = 'Could not refresh your data. What you see may be out of date.'
export const preferencesBoth =
  'Your profile needs a few more answers, and we added new equipment options.'
export const preferencesEquipment = 'We added new equipment options. Review yours.'
export const preferencesIncomplete =
  "Your preferences aren't complete, so your block may not be personalised."
export const preferencesComplete = 'Complete now'
export const preferencesReview = 'Review now'
/** Under Today: "12 workouts · 3 weeks streak". */
export const footer = (workouts: number, weeks: number) =>
  `${plural(workouts, { one: `${workouts} workout`, other: `${workouts} workouts` })} · ${plural(weeks, { one: `${weeks} week streak`, other: `${weeks} weeks streak` })}`

// ---------- the Progress tab's frame ----------
export const progressOffline = 'Progress needs a connection the first time.'
export const historyFailed = "Couldn't load your history."

// ---------- the Settings sheet: its rows, the glossary and the version line ----------
// Loading, Privacy and Sign out are the shell's, above.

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

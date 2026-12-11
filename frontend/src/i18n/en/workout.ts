// Today and the workout in progress: the day cards, the exercise rows, the set circles, the rest and
// timer bars, the end-of-workout sheets and the save messages. Part of the entry: a workout runs offline.
import { plural } from '../format.ts'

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

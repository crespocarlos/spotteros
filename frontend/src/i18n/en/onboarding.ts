// The profile form (`OnboardingForm`, a lazy chunk): the first-run steps, "Edit my answers" and Preferences.
// The equipment names, categories and presets are the catalogue's (data/equipment.json) and are not here.
// One export per message: consumers `import * as onboarding`, so the names minify (docs/i18n.md).
import { plural } from '../format.ts'

const days = (n: number) => plural(n, { one: `${n} day`, other: `${n} days` })

// The step titles.
export const stepAbout = 'About you'
export const stepSchedule = 'Schedule'
export const stepEquipment = 'Equipment'
export const stepHealth = 'Health and notes'

/** The fields in "Please fix: …", by field. */
export const fieldLabels = {
  experience: 'experience',
  goal: 'goal',
  days: 'days per week',
  sessionMinutes: 'workout length',
  equipment: 'equipment',
  avoidEquipment: 'equipment to avoid',
  injuries: 'injuries',
  notes: 'notes',
}
/** The experience choices, by value. */
export const experience = {
  beginner: { label: 'Beginner', hint: 'New to lifting, or back after a long break' },
  intermediate: { label: 'Intermediate', hint: 'Training regularly for a year or more' },
  advanced: { label: 'Advanced', hint: 'Several years of structured training' },
}
/** The goal choices, by value. */
export const goals = {
  powerbuilding: {
    label: 'Strength and size',
    hint: 'Heavy lifts plus muscle-building work, together',
  },
  hypertrophy: { label: 'Build muscle', hint: 'More reps and volume to grow muscle size' },
  strength: { label: 'Get stronger', hint: 'Heavier weights and fewer reps on the big lifts' },
  fat_loss: { label: 'Lean out', hint: 'Keep your muscle while you lose fat' },
  maintenance: { label: 'Maintain', hint: 'Hold on to the fitness you have, with less time' },
  general_fitness: {
    label: 'General fitness',
    hint: 'A balanced mix to feel fitter and healthier',
  },
}
/** The workout lengths, by the minutes of the choice. */
export const sessionLengths = {
  30: 'Up to 30 minutes',
  45: 'Up to 45 minutes',
  60: 'Up to 1 hour',
  75: 'Up to 1h 15 min',
  90: 'Up to 1h 30 min',
  120: 'Up to 2 hours',
}
/** The injury choices, by value. */
export const injuries = {
  shoulder: 'Shoulder',
  elbow: 'Elbow',
  wrist: 'Wrist',
  'lower-back': 'Lower back',
  knee: 'Knee',
  hip: 'Hip',
  neck: 'Neck',
  other: 'Other',
}

// A field's error.
export const errorExperience = 'Pick your experience level.'
export const errorGoal = 'Pick a goal.'
export const errorDays = 'Choose how many days a week you can train.'
export const errorDaysOrder = 'The first number cannot be higher.'
export const errorSessionMinutes = 'Choose a workout length.'
export const errorEquipment = 'Pick at least one piece of equipment.'
export const errorEquipmentAllAvoided = 'Keep at least one piece of equipment you are happy to use.'
export const errorNotesTooLong = (max: number) => `Notes can be up to ${max} characters.`

// The form around the steps.
export const titleUpdate = 'Update preferences'
export const titleResubmit = 'Edit your answers'
export const titleFirst = 'Set up your training'
export const descriptionUpdate =
  "Review and update your preferences below. We'll use these to build your next block."
export const descriptionFirst = 'Tell us about your training so we can build your first block.'
export const saving = 'Saving…'
export const noChanges = 'No changes'
export const updatePreferences = 'Update preferences'
export const saveChanges = 'Save changes'
export const saveAndContinue = 'Save and continue'
export const next = 'Next'
export const pleaseFix = (fields: string) => `Please fix: ${fields}.`
export const prefLoadError =
  'Could not load your previous preferences — you can re-enter them below.'
export const needsLook = 'Some answers need another look.'
export const saveOffline = 'Could not reach the server — check your connection and try again.'
export const saveFailed = 'Something went wrong — please try again.'
/** "Step 2 of 4". */
export const stepOf = (n: number, total: number) => `Step ${n} of ${total}`
export const progressLabel = 'Onboarding progress'

// About you.
export const experienceLabel = 'Experience level'
export const goalLabel = 'What do you want from training?'

// Schedule.
export const daysLabel = 'Days per week'
export const flexible = 'My week is flexible'
export const everyDay = 'Already every day'
export const pickDays = 'Pick the number of days you can train.'
export const exactlyDays = (n: number) => `Exactly ${days(n)} a week.`
export const upToDays = (min: number, max: number) =>
  `${days(min)} a week, up to ${max} when it suits you.`
export const lengthLabel = 'Workout length'
export const lengthHint = 'The longest a workout can take, warm-up included.'
export const lengthPlaceholder = 'Select workout length…'

// Equipment.
export const equipmentTitle = 'Your equipment'
export const clearAll = 'Clear all'
export const selectAll = 'Select all'
export const equipmentHowTo = 'Tap once if you have it, twice to never use it.'
export const notOwned = 'Not owned'
export const haveIt = 'Have it'
export const neverUse = 'Never use'
export const quickStart = 'Quick start'
export const presetHint = 'Start with a preset, then adjust below.'
export const categoryNone = 'None'
export const categoryAll = 'All'
/** An item's state, for a screen reader, by state. */
export const equipmentStates = { none: 'not selected', own: 'have it', avoid: 'never use' }
/** The accessible name of an item: its state and what the next tap does. */
export const equipmentChip = (label: string, state: string, next: string) =>
  `${label}, ${state}. Tap to mark ${next}`
/** Said after a tap. */
export const equipmentAnnounce = (label: string, state: string) => `${label}: ${state}`
export const equipmentCount = (have: number, avoid: number) =>
  avoid > 0 ? `${have} have · ${avoid} avoid` : `${have} have`
/** `count` is an `equipmentCount` line. */
export const equipmentTotal = (count: string, total: number) => `${count} of ${total}`

// Health and notes.
export const injuriesLabel = 'Injuries or limitations'
export const injuryDetails = 'Details'
export const injuryDetailsPlaceholder = 'e.g. right shoulder pain overhead'
export const avoidExercises = 'Exercises to avoid'
export const avoidExercisesPlaceholder = 'e.g. push-ups, pull-ups'
export const favourites = 'Favourite exercises'
export const favouritesPlaceholder = 'e.g. barbell bench press, Romanian deadlift'
export const remarks = 'Other remarks'
export const remarksPlaceholder = 'Anything else for the coach…'

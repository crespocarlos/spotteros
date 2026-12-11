// The set editor (`SetEditorSheet`, a lazy chunk that a workout needs offline): the sets panel and the plate line.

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

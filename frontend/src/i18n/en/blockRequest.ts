// "Ask for a new block" and "What the coach used for this block" (`BlockRequestSheet`, a lazy chunk opened from Plan).
// One export per message: consumers `import * as blockRequest` (docs/i18n.md). The records are data, indexed at runtime.
import { plural } from '../format.ts'

const REFUSED: Readonly<Record<string, string>> = {
  no_block: 'Your first block is still on its way. You can ask for another once it arrives.',
  invalid: 'That reason was not accepted. Choose one from the list and try again.',
}

/** After "Ask for a new block", and while that request is open. True with and without the first-block run. */
export const requested = 'Requested. Your new block usually arrives within a day.'
/**
 * What the sheet says when `request_new_block` refuses (the codes of db/migrations/022_block_requests.sql);
 * undefined for a code it does not know. `limit` is the server's (`block_request_status`), never a number here.
 */
export const refused = (code: string, limit: number): string | undefined =>
  code === 'limit_reached'
    ? plural(limit, {
        one: 'You have asked for a new block in the last 30 days. You can ask again once it is more than 30 days old.',
        other: `You have asked for ${limit} new blocks in the last 30 days. You can ask again once one of them is more than 30 days old.`,
      })
    : REFUSED[code]

export const title = 'Ask for a new block'
export const loading = 'Loading…'
export const loadFailed = 'Could not check your requests. Try again in a moment.'
export const sendFailed = 'Could not send your request. Try again in a moment.'
export const tryAgain = 'Try again'
export const keepTraining =
  'Keep training on this block until then. What you log stays in your history.'
export const close = 'Close'
export const intro =
  'The coach builds a new block for you, usually within a day. It replaces this one from the day it arrives. What you log stays in your history.'
export const why = 'Why? (optional)'
/** The reasons to choose from, by `BlockRequestReason`. */
export const reasons = {
  too_hard: 'Too hard',
  too_easy: 'Too easy',
  wrong_equipment: 'Wrong equipment',
  other: 'Something else',
}
/** "You can ask twice in 30 days. 1 left." */
export const budget = (limit: number, left: number) => {
  const times = limit === 1 ? 'once' : limit === 2 ? 'twice' : `${limit} times`
  return `You can ask ${times} in 30 days. ${left === 0 ? 'None left now.' : `${left} left.`}`
}
export const sending = 'Sending…'
export const send = 'Ask for a new block'

// ---------- what the coach used for this block ----------
export const inputsTitle = 'What the coach used for this block'
export const inputsNothing = 'Nothing was recorded for this block.'
/** The reasons in the sentence "Because ...", by `BlockRequestReason`. */
export const reasonWords = {
  too_hard: 'it was too hard',
  too_easy: 'it was too easy',
  wrong_equipment: 'it used the wrong equipment',
  other: 'something else',
}
/** The first-run form's labels (`GOALS`, `EXPERIENCE_OPTIONS` in onboarding/model.ts), copied: BlockRequestSheet.test.tsx keeps them equal. */
export const goals: Readonly<Record<string, string>> = {
  powerbuilding: 'Strength and size',
  hypertrophy: 'Build muscle',
  strength: 'Get stronger',
  fat_loss: 'Lean out',
  maintenance: 'Maintain',
  general_fitness: 'General fitness',
}
export const experience: Readonly<Record<string, string>> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}
export const goalTerm = 'Goal'
export const experienceTerm = 'Experience'
export const daysTerm = 'Days a week'
export const daysRange = (low: number, high: number) =>
  low === high ? `${low}` : `${low} to ${high}`
export const lengthTerm = 'Workout length'
export const minutes = (n: number) => `Up to ${n} minutes`
export const equipmentTerm = 'Equipment'
export const items = (n: number) => plural(n, { one: `${n} item`, other: `${n} items` })
export const adherenceTerm = 'Workouts done last block'
export const percentPlanned = (pct: number) => `${pct}% of planned`
export const effortTerm = 'Average effort'
export const effortOf5 = (n: number) => `${n} of 5`
export const chosenByTerm = 'Exercises chosen by'
export const chosenByModel = 'The coach'
export const chosenByPlanner = 'The standard planner'
export const askedTerm = 'You asked for this block'
export const because = (reason: string) => `Because ${reason}`
export const noReason = 'No reason given'
// The notes reach only the model (the prompt); injuries filter the exercises for both the model and the planner.
export const modelCaption =
  'Your notes and injuries were used too, as you wrote them in your profile.'
export const plannerCaption =
  'Your injuries were used too, to leave out exercises that conflict with them.'

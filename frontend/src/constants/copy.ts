import { brand } from '../brand.ts'
import type { WeekAdjustment } from '../utils/weekAdjust.ts'

/** Words used on more than one screen, kept in one place so they cannot drift apart. */

/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const DISCLAIMER = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`

/**
 * The version of the template's own notice text and disclaimer. Change it when the text changes in a way
 * people must see again, or when a default operator fact changes: everyone is asked once more (the server
 * keeps the version each person accepted, `accept_terms`). A month, `YYYY-MM`.
 */
const TEMPLATE_TERMS_VERSION = '2027-01'

/**
 * The version a build asks people to accept: the template's month, plus `.<digest>` when the deployment's
 * operator facts differ from the template's (the digest names those facts, frontend/operator-config.ts).
 */
export const termsVersionFor = (factsDigest: string): string =>
  factsDigest ? `${TEMPLATE_TERMS_VERSION}.${factsDigest}` : TEMPLATE_TERMS_VERSION

// Injected by Vite (`define` in vite.config.ts) from the instance config; absent under node:test and Vitest.
declare const __NOTICE_DIGEST__: string | undefined

/** The version a person accepts in this build. */
export const TERMS_VERSION = termsVersionFor(
  typeof __NOTICE_DIGEST__ === 'undefined' ? '' : __NOTICE_DIGEST__,
)

const MONTH = 7 // the length of `YYYY-MM`

/**
 * Whether a person must accept `current`. Yes when they accepted nothing, an earlier month, or the same month
 * with other facts (any difference: a digest has no order). No when the stored month is LATER: that is a newer
 * build's acceptance seen by a stale one, and the server would refuse to go back (`older_version`).
 */
export const termsOutdated = (stored: string | undefined, current: string): boolean =>
  !stored ||
  stored.slice(0, MONTH) < current.slice(0, MONTH) ||
  (stored.slice(0, MONTH) === current.slice(0, MONTH) && stored !== current)

/** What the gate says the first time it appears for someone who was already using the app and never accepted any version. */
export const TERMS_ADDED_INTRO =
  'We added a privacy notice and a health disclaimer. Please read and continue.'

/** What the gate says to someone who accepted an older version: the notice changed. */
export const TERMS_RETURNING_INTRO = 'We updated the privacy notice. Please read and continue.'

/** The one line the person ticks before onboarding. */
export const TERMS_LABEL =
  'I have read the privacy notice and understand this is not medical advice.'

/**
 * The health question on the same screen. The answer is never stored or sent: a "yes" only asks for
 * SCREENING_ACK before Continue, and the server keeps the accepted terms version, as for every line here.
 */
export const SCREENING_QUESTION =
  'Has a doctor told you to avoid exercise, or do you have a heart condition, chest pain or fainting when you are active, or an injury that limits how you move?'

/** Shown after a "yes". */
export const SCREENING_ADVICE =
  'Check with a doctor before you start, and show them the kind of training you plan to do. You can still continue.'

/** The tick a "yes" needs before Continue. */
export const SCREENING_ACK = 'I understand, and I will check with a doctor first.'

/** The marker on an exercise row whose confirmed sets beat every earlier workout (glossary: personal record). */
export const PR_MARK = 'PR'

/** Its accessible name, and the lead of the line in the summary after Done. */
export const NEW_PR = 'New personal record'

/** The set editor's plate line for a barbell exercise. */
export const PLATES_COPY = {
  perSide: 'Per side',
  barOnly: 'Bar only',
  belowBar: 'Lighter than the bar',
  closest: 'Closest',
} as const

/** Beside every note the coach wrote. */
export const COACH_DISCLAIMER = 'General training guidance, not medical advice.'

/**
 * What the waiting screen says about how long the first block takes. True with and without the optional
 * first-block run (COACH_FIRST_BLOCK_RUN, docs/coach.md "First block"): the build cannot know which is on.
 */
export const HOLDING_USUAL_WAIT = 'Your first block usually arrives within a day.'

/** After "Ask for a new block", and while that request is open. True with and without the first-block run, as above. */
export const BLOCK_REQUESTED = 'Requested. Your new block usually arrives within a day.'

const BLOCK_REQUEST_REFUSED: Readonly<Record<string, string>> = {
  no_block: 'Your first block is still on its way. You can ask for another once it arrives.',
  invalid: 'That reason was not accepted. Choose one from the list and try again.',
}

/**
 * What the new-block sheet says when `request_new_block` refuses (the codes of db/migrations/022_block_requests.sql);
 * undefined for a code it does not know. `limit` is the server's (`block_request_status`), never a number here.
 */
export const blockRequestRefused = (code: string, limit: number): string | undefined =>
  code === 'limit_reached'
    ? `You have asked for ${limit === 1 ? 'a new block' : `${limit} new blocks`} in the last 30 days. You can ask again once ${limit === 1 ? 'it is' : 'one of them is'} more than 30 days old.`
    : BLOCK_REQUEST_REFUSED[code]

/** Under the week line on Today and Plan, when this week's sets were adjusted from last week (`utils/weekAdjust.ts`). */
export const WEEK_ADJUST_LINE: Record<Exclude<WeekAdjustment, 'none'>, string> = {
  fewer: 'This week: one set fewer on exercises with 3 or more sets. Last week felt hard.',
  unfinished:
    'This week: one set fewer on exercises with 3 or more sets. Last week, some exercises were left undone.',
  more: "This week: one more set on each workout's first exercise. Last week felt easy.",
}

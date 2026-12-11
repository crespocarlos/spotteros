import { brand } from '../brand.ts'

/** Words used on more than one screen, kept in one place so they cannot drift apart. */

/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const DISCLAIMER = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`

/**
 * The version of the template's own notice text and disclaimer. Change it when the text changes in a way
 * people must see again, or when a default operator fact changes: everyone is asked once more (the server
 * keeps the version each person accepted, `accept_terms`). A month, `YYYY-MM`.
 */
const TEMPLATE_TERMS_VERSION = '2026-12'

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

/** Beside every note the coach wrote. */
export const COACH_DISCLAIMER = 'General training guidance, not medical advice.'

/** The notice on Today and Plan when the next block is late (`stats/planOverdue`). */
export const PLAN_OVERDUE_TITLE = 'Your next block is late'

/** `ago` is a plain-words time (`relativeDay`): "3 days ago". */
export const planOverdueBody = (ago: string): string =>
  `Your block ended ${ago} and the next one has not arrived yet. You can keep training: the workouts of this block repeat until the new one is ready.`

/** The subject of the "Email support" link on that notice. */
export const PLAN_OVERDUE_SUPPORT_SUBJECT = 'My next block is late'

/** What the waiting screen says about how long the first block takes. */
export const HOLDING_USUAL_WAIT =
  'Blocks are built once a day, in the morning (UTC), so your first one is usually ready within a day.'

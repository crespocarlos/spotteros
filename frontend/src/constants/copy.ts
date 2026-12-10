import { brand } from '../brand.ts'

/** Words used on more than one screen, kept in one place so they cannot drift apart. */

/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const DISCLAIMER = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`

/**
 * The version of the template's own notice text and disclaimer. Change it when the text changes in a way
 * people must see again: everyone is asked once more (the server keeps the version each person accepted,
 * `accept_terms`, a month compared as text).
 */
const TEMPLATE_TERMS_VERSION = '2026-12'

/** The version in force: the later of the template's and the month the operator last changed a fact the notice states (`operator.noticeVersion`). */
export const termsVersion = (noticeVersion: string): string =>
  noticeVersion > TEMPLATE_TERMS_VERSION ? noticeVersion : TEMPLATE_TERMS_VERSION

// Injected by Vite (`define` in vite.config.ts) from the instance config; absent under node:test and Vitest.
declare const __NOTICE_VERSION__: string | undefined

/** The version a person accepts in this build. */
export const TERMS_VERSION = termsVersion(
  typeof __NOTICE_VERSION__ === 'undefined' ? '' : __NOTICE_VERSION__,
)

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

/** What the waiting screen says about how long the first block takes. */
export const HOLDING_USUAL_WAIT =
  'Blocks are built once a day, in the morning (UTC), so your first one is usually ready within a day.'

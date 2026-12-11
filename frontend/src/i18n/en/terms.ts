// The terms gate before onboarding (`TermsGate`, a lazy chunk): the health question and the line a person ticks.
// Part of the accepted terms: a change to `label` or the screening words needs a `TEMPLATE_TERMS_VERSION` bump
// or a deliberate new hash in termsText.test.tsx. The notice itself is `privacy.ts`, the disclaimer `common.ts`.

export const title = 'One thing before you start'
/** What the gate says the first time it appears for someone who was already using the app and never accepted any version. */
export const addedIntro =
  'We added a privacy notice and a health disclaimer. Please read and continue.'
/** What the gate says to someone who accepted an older version: the notice changed. */
export const returningIntro = 'We updated the privacy notice. Please read and continue.'
/** The one line the person ticks before onboarding. */
export const label = 'I have read the privacy notice and understand this is not medical advice.'
export const readNotice = 'Read the privacy notice'
export const continueLabel = 'Continue'
export const saving = 'Saving…'
export const otherAccount = 'Use a different account'
export const saveFailed = 'Could not save that. Check your connection and try again.'
// What stops Continue, first unmet first.
export const missingAnswer = 'Answer the health question to continue.'
export const missingAcknowledge = 'Tick "I understand" to continue.'
export const missingTick = 'Tick the box to continue.'

export const screeningTitle = 'A health question'
/**
 * The answer is never stored or sent: a "yes" only asks for `screeningAck` before Continue, and the server keeps
 * the accepted terms version, as for every line here.
 */
export const screeningQuestion =
  'Has a doctor told you to avoid exercise, or do you have a heart condition, chest pain or fainting when you are active, or an injury that limits how you move?'
export const screeningYes = 'Yes'
export const screeningNo = 'No'
/** Shown after a "yes". */
export const screeningAdvice =
  'Check with a doctor before you start, and show them the kind of training you plan to do. You can still continue.'
/** The tick a "yes" needs before Continue. */
export const screeningAck = 'I understand, and I will check with a doctor first.'

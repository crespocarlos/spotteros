import { brand } from '../brand.ts'

/** Words used on more than one screen, kept in one place so they cannot drift apart. */

/** The disclaimer line on the sign-in screen and the last onboarding step. */
export const DISCLAIMER = `${brand.name} gives general training guidance, not medical advice. If you have an injury or a health condition, check with a doctor or physio before you start.`

/**
 * The version of the privacy notice and the disclaimer a person accepts. Change it when the text
 * changes in a way people must see again: everyone is asked once more (the server keeps the version
 * each person accepted, `accept_terms`).
 */
export const TERMS_VERSION = '2026-12'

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

/**
 * What happens to a deleted person's data in backups. ONE sentence, used by the privacy notice, the
 * delete sheet and the checklist in docs/privacy-review.md (a test checks all three). The owner's weekly
 * encrypted backup (`backup.yml`) is kept 30 days; the restore drill that proves it can be restored is still
 * pending (docs/privacy-review.md, "Pending edit").
 */
export const DELETION_RETENTION =
  "Supabase keeps its own backups of the database, and the owner keeps an encrypted weekly backup for 30 days; copies of deleted data may remain there for a limited time set by Supabase's plan and, in the owner's backup, for up to 30 days."

/**
 * The company that sends the sign-in email, when the project uses its own SMTP server (Supabase
 * Authentication, Emails, SMTP settings). Empty by default: then the notice says nothing about it. Set
 * it to the provider's name (for example "Resend") when custom SMTP is on.
 */
export const MAIL_PROVIDER = ''

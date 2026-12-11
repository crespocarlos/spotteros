// "Export my data" and "Delete my account" (`AccountData`, a lazy chunk). The import is `import.ts`.
// One export per message: `import * as account` lets the bundler shorten every name (docs/i18n.md).

export const loading = 'Loading…'
export const close = 'Close'
export const cancel = 'Cancel'
export const signOut = 'Sign out'
export const preparing = 'Preparing…'

export const exportTitle = 'Export my data'
export const exportIntro =
  'Saves one file with everything stored about you: your profile, plans, workouts, sets and the invite you used. Your workouts also come as a spreadsheet (CSV): one row per set, weights in kilograms and pounds.'
export const exportFailed = 'Could not export your data. Check your connection and try again.'
/** The middle of the saved file's name, by kind: `<app>-<word>-<date>.json` or `.csv`. Data. */
export const exportFileWord = { json: 'data', csv: 'workouts' }
export const exportSaved = (name: string) => `Saved as ${name}.`
export const exportAsked =
  'Your browser was asked to save the file. If nothing happened, copy it from the box below.'
export const exportCopyLabel = 'Your data as text'
export const downloadJson = 'Download my data'
export const downloadCsv = 'Download workouts as CSV'

export const deleteTitle = 'Delete my account'
/** `retention` is the deployment's backup sentence (`DELETION_RETENTION`). */
export const deleteBody = (retention: string) =>
  `This permanently deletes your profile, plans, workouts and sets, and your sign-in. It cannot be undone. Nothing about you stays in the app, and the invite you used is deleted too. Export your data first if you want a copy. ${retention}`
/** The word a person types to confirm. */
export const confirmWord = 'delete'
export const confirmLabel = (word: string) => `Type ${word} to confirm`
export const confirmError = (word: string) => `Type ${word} to confirm.`
export const deleteFailed = 'Could not delete your account. Nothing may have changed: try again.'
export const deleting = 'Deleting…'
export const deleteSubmit = 'Delete my account and data'

/** The account is deleted but the sign-in could not be removed. */
export const signInKeptTitle = 'Your data is deleted'
/** `contact` is `emailContact` or `askInviter`. */
export const signInKeptBody = (contact: string) =>
  `Your profile, plans and workouts are gone. Your sign-in account could not be removed automatically. ${contact} and it will be removed: the owner can finish it from the dashboard. Signing out clears this device.`
export const emailContact = (address: string) => `Email ${address}`
export const askInviter = 'Ask the person who invited you'

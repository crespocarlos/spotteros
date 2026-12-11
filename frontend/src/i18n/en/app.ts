// The shell of the app (part of the entry): the tabs, page and sheet chrome, the shared controls of `ui/`, the
// loading and load-error states, and the full-screen status screens. Words several screens use are `common.ts`.
// One export per message: consumers `import * as app`, so the names minify (docs/i18n.md).
import { brand } from '../../brand.ts'

// The actions and states every screen shares: one message each, wherever it shows.
export const loading = 'Loading…'
export const retry = 'Retry'
export const reload = 'Reload'
export const tryAgain = 'Try again'
export const checkAgain = 'Check again'
export const signOut = 'Sign out'
export const close = 'Close'
/** After a label: the field must be filled in. */
export const required = '(required)'
export const back = 'Back'
/** The Back button's accessible name; `place` is one of the `place*` words. */
export const backTo = (place: string) => `Back to ${place}`
/** Where Back goes, in the words of `backTo`. */
export const placeWorkouts = 'workouts'
export const placeWaitingScreen = 'the waiting screen'
export const placeSignIn = 'sign in'
/** A lazy part of the screen that could not be fetched (`lazyComponent`). */
export const partNotLoaded = 'This part could not be loaded.'
/** When even the crash screen could not be loaded. */
export const crashFallback = 'Something went wrong. Reload the app to carry on.'
/** The tab names, by route. */
export const tabNames = { today: 'Today', plan: 'Plan', progress: 'Progress' }
/** The tab bar's accessible name. */
export const tabsLabel = 'Main'
export const settings = 'Settings'
/** The privacy page's title, and the link to it from Settings and the sign-in screen. */
export const privacy = 'Privacy'
export const swapsFailed = "Couldn't load your swaps"
/** The link at the foot of a status screen. */
export const emailSupport = 'Email support'
export const otherAccount = 'Use a different account'
export const signedInAs = (email: string) => `Signed in as ${email}`

// Retry screens. A `*Subject` is the support email's subject (after the app's name).
export const authUnavailableTitle = 'Sign-in is unavailable.'
export const authUnavailableBody =
  'Sign-in is having trouble right now. You are still signed in — try again in a moment.'
export const authUnavailableSubject = 'Sign-in trouble'
export const connectionErrorTitle = "Can't reach the server."
export const connectionErrorBody = "Couldn't connect — check your connection and try again."
export const connectionErrorSubject = 'Connection problem'
export const preferencesErrorTitle = 'Your preferences did not load.'
export const preferencesErrorBody = "Couldn't load your preferences."
export const preferencesErrorSubject = 'Preferences did not load'

// The person is signed in but may not use the app.
export const conflictMessage = 'This email is already linked to a different sign-in method.'
export const conflictNextWithGoogle =
  'Sign out, then sign in the way you did the first time: with Google, or with an email code.'
export const conflictNext = 'Sign out, then sign in with an email code.'
export const conflictSubject = 'Sign-in conflict'
export const notVerifiedMessage = 'Your email address has not been confirmed yet.'
export const notVerifiedNext =
  'Open the confirmation email we sent and follow its link, or sign out and sign in with an email code.'
export const notVerifiedSubject = 'Email not confirmed'
export const notEnrolledMessage = `This email address isn't on the list for ${brand.name}.`
export const notEnrolledNext = `${brand.name} is invite-only. Have an invite code? Enter it below. If not, ask the person who invited you to add this address, or sign in with the address they invited.`
export const notEnrolledSubject = 'Access request'
export const haveInviteCode = 'Have an invite code?'
export const removedMessage = 'This account has been deactivated.'
export const removedNext = 'If you would like to come back, email us and we will take a look.'
export const removedSubject = 'Account deactivated'

// The profile is saved and the first block is not ready (or generation went wrong).
export const holdingPostGeneration = "We're building your first block."
export const holdingWaiting = 'Your answers are saved and your first block is being prepared.'
export const holdingEscalatedTimeout = 'Your block is taking longer than expected.'
export const holdingError = 'There was a problem building your block.'
export const editAnswers = 'Edit my answers'
export const holdingSubject = 'First block'
export const holdingEmailUs = 'Email us and we will sort it out.'
export const holdingUnreachable = "Can't reach the server, trying again."
export const holdingChecksItself =
  'This page checks by itself. You can close the app and come back.'

// The block could not be shown.
export const scheduleErrorSubject = 'Block problem'
export const loadFailedMessage = "Couldn't load your block."
export const loadFailedNext = 'Check your connection, then tap Retry.'
export const notReadyMessage = "Your block isn't ready yet. Check back in a few minutes."
export const notReadyNext =
  'New blocks are built once a day, in the morning (UTC). Tap Check again later.'
export const emptyBlockMessage = 'Your current block has no workouts.'
export const emptyBlockNext = 'Tap Reload. If it is still empty, email us.'
export const tooNewMessage = "This version of the app can't show your block."
export const tooNewNext =
  'Your block was made for a newer version. Tap Reload to update the app. If this screen comes back, email us.'

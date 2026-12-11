// The sign-in screen (`AuthGate`, part of the entry). The disclaimer under it is `common.disclaimer`.
// One export per message: consumers `import * as auth`, so the names minify (docs/i18n.md).

export const intro =
  'A training plan built around your goals, equipment and schedule: a new four-week block every month, and your workouts tracked in one place.'
export const inviteOnly = 'Invite-only. Sign in with the email address you were invited with.'
export const haveInvite = 'I have an invite code'
export const inviteLabel = 'Invite code'
/** The code's shape in the empty field. */
export const invitePlaceholder = 'xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx'
export const inviteHint = 'New here? Enter the code you were given, then sign in below.'
/** Between the Google button and the email form. */
export const or = 'or'
export const email = 'Email'
export const emailMe = 'Email me a code'
export const sending = 'Sending…'
export const sentCode = (length: number, email: string) =>
  `We sent a ${length}-digit code to ${email}.`
export const code = 'Code'
export const verify = 'Verify'
export const checking = 'Checking…'
export const resendIn = (seconds: number) => `Send a new code in ${seconds} s`
export const resend = 'Send a new code'
export const canResend = 'You can ask for a new code.'
export const newCodeSent = 'A new code is on its way.'
export const otherEmail = 'Use another email'
export const acceptNotice = 'By continuing you accept the privacy notice.'
export const enterCode = (length: number) => `Enter the ${length}-digit code from the email.`

// Errors. Only these sentences are shown: the provider's own message is read to pick one, never displayed.
export const tooManyCodes = 'Too many tries. Wait a minute, then ask for a new code.'
export const codeWrong = 'That code is wrong or has expired. Check it, or ask for a new one.'
export const offline = "Can't reach the server. Check your connection and try again."
export const codeFailed = 'That code did not work. Check it, or ask for a new one.'
export const notInvited =
  'That address is not on the invite list. Use the email you were invited with.'
export const tooManyEmails = 'Too many emails. Wait a minute, then try again.'
export const sendFailed = 'Could not send the code. Check the address and try again.'
export const googleFailed = 'Google sign-in did not work. Try again, or use an email code.'
export const googleUnavailable = 'Google sign-in is unavailable. Use an email code instead.'
/** The sign-up hook refused a new account: the address is not on the list and holds no reservation. */
export const inviteRequired =
  'This app is invite-only. Enter your invite code above, then sign in again.'

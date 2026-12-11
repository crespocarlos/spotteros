// "Have an invite code?" after sign-in (`InviteRedeem`, a lazy chunk). The sign-in screen's own invite messages
// are `inviteFirst.ts` (another chunk).

export const label = 'Invite code'
/** The code's shape in the empty field. */
export const placeholder = 'xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx'
export const join = 'Join'
export const checking = 'Checking…'
export const empty = 'Enter the code you were given.'
export const offline = 'Could not check the code. Check your connection and try again.'
/** Why `redeem_invite` refused, by reason. */
export const refusals = {
  invalid_code: 'That code is wrong, already used or expired. Check it, or ask for a new one.',
  too_many_attempts: 'Too many tries. Wait an hour, then try again.',
  already_enrolled: 'This address is already on the list.',
  removed: 'This account was removed. Email support if that is a mistake.',
}
/** `google`: the build offers Google sign-in. */
export const notVerified = (google: boolean) =>
  `Your email address is not confirmed. Sign out, sign in with an email code${google ? ' or Google' : ''}, and try again.`

// The invite code typed on the sign-in screen (`inviteFirst`, a lazy chunk): what the invite field says when the
// address could not be reserved.

/** Why `reserve_invite` refused, by reason. */
export const refusals = {
  invalid_code:
    'That invite code is wrong, already used or expired. Check it, or ask for a new one.',
  too_many_attempts: 'This invite code was tried with too many addresses. Ask for a new one.',
  invalid_email: 'Enter a valid email address.',
}
export const noEmail =
  'Could not read the address of that Google account. Use an email code instead.'
export const offline = "Can't reach the server. Check your connection and try again."
export const notChecked = 'Could not check the invite code. Try again.'

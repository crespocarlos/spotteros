// The crash screen (`Crash`, a lazy chunk a workout needs offline). Its Reload button is `app.reload`.

export const title = 'Something went wrong.'
export const startFresh = 'Sign out and start fresh'
export const confirmFresh = 'Yes, sign out and clear this device'
/** The support email's subject (after the app's name). */
export const subject = 'The app stopped working'
/** `address`: the support address, or null when the build has none. */
export const body = (address: string | null) =>
  `Reload the app to carry on. Everything you already saved is safe. ${
    address
      ? `If it keeps happening, write to ${address}.`
      : 'If it keeps happening, ask the person who invited you.'
  }`
export const freshWarning =
  'This signs you out and removes what this device stored for you: a workout you had not saved yet is lost. Tap again to go ahead.'

// Set by Vite from `VITE_GOOGLE_CLIENT_ID` (the `notice-digest` plugin in vite.config.ts), so a build without Google
// leaves the Google code out; absent under Vitest, where the env is read instead and a test may stub it.
declare const __GOOGLE_SIGN_IN__: boolean | undefined

/**
 * Whether this build offers Google sign-in: `VITE_GOOGLE_CLIENT_ID` is set. Unset, the sign-in screen offers the
 * emailed code alone and the privacy notice does not name Google.
 */
export const googleSignInOn = (): boolean =>
  typeof __GOOGLE_SIGN_IN__ === 'boolean'
    ? __GOOGLE_SIGN_IN__
    : (import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '').trim() !== ''

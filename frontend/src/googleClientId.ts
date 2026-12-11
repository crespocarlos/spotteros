/**
 * The Google client id as the app uses it, trimmed: '' when unset or blank. The one place it is normalised: the
 * build's switch (vite.config.ts), `googleSignInOn` and `googleSignIn.ts` all read it through here. No browser or
 * Vite types, so the build config can import it.
 */
export const googleClientId = (raw: string | undefined): string => (raw ?? '').trim()

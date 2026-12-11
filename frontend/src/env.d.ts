/** The `version` of frontend/package.json, injected by Vite (`define` in vite.config.ts). */
declare const __APP_VERSION__: string

/** The deployment's brand (`instance/spotter.config.json`), injected by Vite (`define` in vite.config.ts and vitest.config.ts). */
declare const __BRAND__: { name: string; shortName: string }

/** The build's language (`language` of the instance config), injected by Vite; absent under node:test and Vitest (English). */
declare const __LANGUAGE__: string | undefined

interface ImportMetaEnv {
  /** The Google OAuth client id (build time). Unset: no Google sign-in, the emailed code alone. */
  readonly VITE_GOOGLE_CLIENT_ID?: string
  /** Where "Email support" links go (build time). Unset: the link is left out. */
  readonly VITE_SUPPORT_EMAIL?: string
  /** Digits in the emailed sign-in code; must equal Supabase's Email OTP length (6 to 10, default 6). */
  readonly VITE_OTP_LENGTH?: string
}

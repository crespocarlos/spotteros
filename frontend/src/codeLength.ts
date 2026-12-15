/**
 * Digits in the emailed sign-in code: `VITE_OTP_LENGTH`, which must equal the Supabase project's
 * "Email OTP length" (Supabase accepts 6 to 10). Pure and free of browser and build-time globals, so
 * the app (`AuthGate`), `npm run setup` and `npm run doctor` read the one rule.
 */
export const DEFAULT_CODE_LENGTH = 6
export const MAX_CODE_LENGTH = 10

/**
 * The code length a `VITE_OTP_LENGTH` value gives: a number outside 6 to 10 is clamped; anything that
 * is not a whole number is ignored and the default of six is used.
 */
export const parseCodeLength = (raw: unknown): number => {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) return DEFAULT_CODE_LENGTH
  return Math.min(MAX_CODE_LENGTH, Math.max(DEFAULT_CODE_LENGTH, Number(raw.trim())))
}

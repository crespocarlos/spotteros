// Invite first: a code typed on the sign-in screen reserves the address BEFORE the account exists, so
// the Supabase "Before User Created" hook lets the sign-up in (db/migrations/019_invite_first.sql).
// A lazy chunk, loaded only when a code was entered. The code is kept for this tab, so the
// "Have an invite code?" form after sign-in (InviteRedeem) is filled in already: redeeming it is
// still what puts the person on the list.
import { accountApi, type ReserveOutcome, type ReserveReason } from './accountApi.ts'
import type { Result } from './data.ts'
import { logger } from './logger.ts'
import { INVITE_CODE_KEY, isRecord, readTabText, writeTabText } from './utils/storage.ts'

/** The code entered before sign-in, for the redeem form; null when there is none. */
export const savedInviteCode = (): string | null => readTabText(INVITE_CODE_KEY)
const saveInviteCode = (code: string): void => writeTabText(INVITE_CODE_KEY, code.trim())
export const forgetInviteCode = (): void => writeTabText(INVITE_CODE_KEY, null)

/** True when something other than spaces and dashes was typed. */
const hasInviteCode = (code: string): boolean => code.replace(/[\s-]/g, '') !== ''

/**
 * The `email` claim of the ID token Google Identity Services returned. Not verified here: Supabase
 * verifies the token, and the reservation only lets that address's sign-up through the hook.
 */
export const emailFromCredential = (credential: string): string | null => {
  const payload = credential.split('.')[1]
  if (!payload) return null
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')
    const bytes = Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
    const claims: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return isRecord(claims) && typeof claims.email === 'string' && claims.email.includes('@')
      ? claims.email
      : null
  } catch (error) {
    logger.warn('credential', error)
    return null
  }
}

const REFUSALS: Record<ReserveReason, string> = {
  invalid_code:
    'That invite code is wrong, already used or expired. Check it, or ask for a new one.',
  too_many_attempts: 'Too many tries with this address. Wait an hour, then try again.',
  invalid_email: 'Enter a valid email address.',
}
const NO_EMAIL = 'Could not read the address of that Google account. Use an email code instead.'
const OFFLINE = "Can't reach the server. Check your connection and try again."
const NOT_CHECKED = 'Could not check the invite code. Try again.'

export type InviteFirst<T> = { ok: true; value: T } | { ok: false; message: string }

interface Steps<T> {
  /** What was typed in the invite field; blank skips the reservation. */
  code: string
  /** The address the sign-up will use; null when it could not be read. */
  email: string | null
  signIn: () => Promise<T>
  reserve?: (code: string, email: string) => Promise<Result<ReserveOutcome>>
  remember?: (code: string) => void
}

/**
 * Reserve, then sign in. With a code: the reservation must succeed before `signIn` runs, and the code
 * is kept for the redeem form. Without one: `signIn` alone (a listed address needs no code). A refused
 * reservation answers a message for the invite field; an error from `signIn` is thrown as it is.
 */
export const reserveThenSignIn = async <T>({
  code,
  email,
  signIn,
  reserve = accountApi.reserveInvite,
  remember = saveInviteCode,
}: Steps<T>): Promise<InviteFirst<T>> => {
  if (hasInviteCode(code)) {
    if (!email) return { ok: false, message: NO_EMAIL }
    const res = await reserve(code, email)
    if (!res.ok) return { ok: false, message: res.error.kind === 'offline' ? OFFLINE : NOT_CHECKED }
    if (!res.data.reserved) return { ok: false, message: REFUSALS[res.data.reason] }
    remember(code)
  }
  return { ok: true, value: await signIn() }
}

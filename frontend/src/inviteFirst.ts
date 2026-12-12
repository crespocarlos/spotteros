// Invite first: a code typed on the sign-in screen reserves the address BEFORE the account exists, so
// the Supabase "Before User Created" hook lets the sign-up in (db/migrations/019_invite_first.sql).
// Used only when a code was entered. The code is kept for this tab, so the
// "Have an invite code?" form after sign-in (InviteRedeem) is filled in already: redeeming it is
// still what puts the person on the list.

import { isRecord } from '../../lib/util/record.ts'
import { accountApi, type ReserveOutcome, type ReserveReason } from './accountApi.ts'
import type { Result } from './data.ts'
import * as onboarding from './i18n/en/onboarding.ts'
import { logger } from './logger.ts'
import { saveInviteCode } from './utils/storage.ts'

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

const REFUSALS: Record<ReserveReason, string> = onboarding.inviteFirstRefusals

export type InviteFirst<T> = { ok: true; value: T } | { ok: false; message: string }

interface Steps<T> {
  /** What was typed in the invite field (not blank). */
  code: string
  /** The address the sign-up will use; null when it could not be read. */
  email: string | null
  signIn: () => Promise<T>
  reserve?: (code: string, email: string) => Promise<Result<ReserveOutcome>>
  remember?: (code: string) => void
}

/**
 * Reserve, then sign in: the reservation must succeed before `signIn` runs, and the code is kept for
 * the redeem form. The caller (AuthGate) calls this only when a code was typed. A refused reservation
 * answers a message for the invite field; an error from `signIn` is thrown as it is.
 */
export const reserveThenSignIn = async <T>({
  code,
  email,
  signIn,
  reserve = accountApi.reserveInvite,
  remember = saveInviteCode,
}: Steps<T>): Promise<InviteFirst<T>> => {
  if (!email) return { ok: false, message: onboarding.noEmail }
  const res = await reserve(code, email)
  if (!res.ok) {
    return {
      ok: false,
      message: res.error.kind === 'offline' ? onboarding.inviteFirstOffline : onboarding.notChecked,
    }
  }
  if (!res.data.reserved) return { ok: false, message: REFUSALS[res.data.reason] }
  remember(code)
  return { ok: true, value: await signIn() }
}

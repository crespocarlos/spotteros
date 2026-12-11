// The account functions the app calls rarely: accept the terms, reserve and redeem an invite, export and delete.
// A lazy chunk (nothing here is needed to open the app); it calls the database through `data.rpc`, so it
// shares the session refresh and the one error mapper of data.ts. Every failure comes back as a value.
import { type DataFailure, data, type Result } from './data.ts'

type Rpc = typeof data.rpc

const ok = <T>(value: T): Result<T> => ({ ok: true, data: value })
const fail = (kind: DataFailure['kind'], message?: string): Result<never> => ({
  ok: false,
  error: message === undefined ? { kind } : { kind, message },
})

/** Why an invite code was not accepted (what `redeem_invite` answers). */
export type RedeemReason =
  | 'invalid_code'
  | 'too_many_attempts'
  | 'already_enrolled'
  | 'removed'
  | 'email_not_verified'

export type RedeemOutcome = { joined: true } | { joined: false; reason: RedeemReason }

const REASONS: readonly string[] = [
  'invalid_code',
  'too_many_attempts',
  'already_enrolled',
  'removed',
  'email_not_verified',
]

interface Reply {
  ok?: boolean
  error?: string
  auth_deleted?: boolean
}

/** Why an invite code could not reserve the address before sign-up (what `reserve_invite` answers). */
export type ReserveReason = 'invalid_code' | 'too_many_attempts' | 'invalid_email'

export type ReserveOutcome = { reserved: true } | { reserved: false; reason: ReserveReason }

const RESERVE_REASONS: readonly string[] = ['invalid_code', 'too_many_attempts', 'invalid_email']

/** `publicRpc` calls without a session (`data.publicRpc`): only `reserveInvite` uses it. */
export const createAccountApi = (rpc: Rpc, publicRpc: Rpc = rpc) => {
  /** Record that the person accepted this version of the privacy notice. */
  const acceptTerms = async (version: string): Promise<Result<null>> => {
    const res = await rpc<Reply>('accept_terms', { version })
    if (!res.ok) return res
    if (res.data?.ok) return ok(null)
    // The server already holds a newer version than this one: the person accepted at least this.
    if (res.data?.error === 'older_version') return ok(null)
    if (res.data?.error === 'removed') return fail('removed')
    if (res.data?.error === 'not_enrolled') return fail('not_enrolled')
    return fail('error', String(res.data?.error ?? 'unexpected answer'))
  }

  /** Use an invite code: the person is put on the list from the address they signed in with. */
  const redeemInvite = async (code: string): Promise<Result<RedeemOutcome>> => {
    const res = await rpc<Reply>('redeem_invite', { code })
    if (!res.ok) return res
    if (res.data?.ok) return ok({ joined: true })
    const reason = res.data?.error
    if (reason && REASONS.includes(reason))
      return ok({ joined: false, reason: reason as RedeemReason })
    return fail('error', String(reason ?? 'unexpected answer'))
  }

  /**
   * Before sign-up: check the code and reserve the address for an hour, so the sign-up hook lets the
   * new account in. The code is not consumed: `redeemInvite` does that after sign-in.
   */
  const reserveInvite = async (code: string, email: string): Promise<Result<ReserveOutcome>> => {
    const res = await publicRpc<Reply>('reserve_invite', { code, email })
    if (!res.ok) return res
    if (res.data?.ok) return ok({ reserved: true })
    const reason = res.data?.error
    if (reason && RESERVE_REASONS.includes(reason))
      return ok({ reserved: false, reason: reason as ReserveReason })
    return fail('error', String(reason ?? 'unexpected answer'))
  }

  /** Everything stored about the person, as one document. */
  const exportMyData = async (): Promise<Result<unknown>> => {
    const res = await rpc<unknown>('export_my_data')
    if (!res.ok) return res
    if (typeof res.data !== 'object' || res.data === null) return fail('error', 'unexpected answer')
    return ok(res.data)
  }

  /**
   * Delete the account. `authDeleted: false` means the data is gone but the sign-in account is still
   * there (the database may not be allowed to remove it): the owner finishes it with the purge script.
   */
  const deleteMyAccount = async (): Promise<Result<{ authDeleted: boolean }>> => {
    const res = await rpc<Reply>('delete_my_account')
    if (!res.ok) return res
    if (!res.data?.ok) return fail('error', String(res.data?.error ?? 'unexpected answer'))
    return ok({ authDeleted: res.data.auth_deleted !== false })
  }

  return { acceptTerms, redeemInvite, reserveInvite, exportMyData, deleteMyAccount }
}

export const accountApi = createAccountApi(data.rpc, data.publicRpc)

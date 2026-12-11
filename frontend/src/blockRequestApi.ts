// Ask for a new block (`request_new_block`) and read the budget (`block_request_status`), db/migrations/022.
// Part of the new-block sheet's lazy chunk; it calls the database through `data.rpc`, so it shares the session refresh
// and the one error mapper of data.ts. Every failure comes back as a value.
import type { DataFailure, Result } from './data.ts'
import type { BlockRequestReason } from './types.ts'

type Rpc = <T>(name: string, args?: Record<string, unknown>) => Promise<Result<T | null>>

export interface BlockRequestStatus {
  /** A request is waiting for the next coach run. */
  open: boolean
  /** Requests the 30-day budget still allows. */
  left: number
  limit: number
}

/** `requested`, or the server's refusal code (`limit_reached`, `no_block`, `invalid`), which the sheet words. */
export type RequestOutcome = { requested: true } | { requested: false; refusal: string }

interface Reply {
  ok?: boolean
  error?: string
  open?: boolean
  left?: number
  limit?: number
}

/** Who is asking was refused: the app's own failure kinds, so `handleFailure` shows the right screen. */
const WHO: Record<string, DataFailure['kind']> = {
  not_signed_in: 'signed_out',
  not_enrolled: 'not_enrolled',
  removed: 'removed',
}

const refusedWho = (code: string | undefined): Result<never> | null => {
  const kind = WHO[code ?? '']
  return kind ? { ok: false, error: { kind } } : null
}

const unexpected = (code: string | undefined): Result<never> => ({
  ok: false,
  error: { kind: 'error', message: String(code ?? 'unexpected answer') },
})

export const createBlockRequestApi = (rpc: Rpc) => {
  const status = async (): Promise<Result<BlockRequestStatus>> => {
    const res = await rpc<Reply>('block_request_status')
    if (!res.ok) return res
    const body = res.data
    if (body?.ok !== true) return refusedWho(body?.error) ?? unexpected(body?.error)
    return {
      ok: true,
      data: {
        open: body.open === true,
        left: Number(body.left ?? 0),
        limit: Number(body.limit ?? 0),
      },
    }
  }

  /** An open request already waiting counts as requested: the person sees the same pending state. */
  const request = async (reason: BlockRequestReason | null): Promise<Result<RequestOutcome>> => {
    const res = await rpc<Reply>('request_new_block', { reason })
    if (!res.ok) return res
    const body = res.data
    if (body?.ok === true || body?.error === 'already_requested')
      return { ok: true, data: { requested: true } }
    const who = refusedWho(body?.error)
    if (who) return who
    if (body?.error) return { ok: true, data: { requested: false, refusal: body.error } }
    return unexpected(undefined)
  }

  return { status, request }
}

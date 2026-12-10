// The exercise choice calls: rate, never again (exclude and restore), swap and undo, and the list of
// excluded exercises. A lazy chunk (only the options sheet and the Undo of a swapped row need it); it
// calls the database through `data.rpc` and `data.query`, so it shares the session refresh and the one
// error mapper of data.ts. Every failure comes back as a value: a transport or account failure as a
// `DataFailure` for `handleFailure`, a refusal of the function as `{ done: false, reason }`.
import { type DataFailure, data, type Result } from './data.ts'

type Rpc = typeof data.rpc
type Query = typeof data.query

/** The reason chips of a rating (the codes `exercise_feedback.reasons` accepts). */
export const REASON_CODES = [
  'hurts',
  'no_equipment',
  'too_hard',
  'too_easy',
  'dont_like',
  'unclear',
] as const
export type ReasonCode = (typeof REASON_CODES)[number]

export type Rating = -1 | 0 | 1

/** Why a function refused (migration 013); nothing was written. */
export type Refusal =
  | 'unknown_exercise'
  | 'invalid_rating'
  | 'invalid_reasons'
  | 'note_too_long'
  | 'no_schedule'
  | 'no_block'
  | 'stale_block'
  | 'no_slot'
  | 'no_alternatives'
  | 'not_an_option'
  | 'excluded'
  | 'already_on_day'

const REFUSALS: readonly string[] = [
  'unknown_exercise',
  'invalid_rating',
  'invalid_reasons',
  'note_too_long',
  'no_schedule',
  'no_block',
  'stale_block',
  'no_slot',
  'no_alternatives',
  'not_an_option',
  'excluded',
  'already_on_day',
]

export type Outcome<T = object> = ({ done: true } & T) | { done: false; reason: Refusal }

/** A slot of the current block, as a swap names it. */
export interface SlotRef {
  block_id: number
  day_index: number
  slot_index: number
}

/** One excluded exercise, by the name stored when it was excluded. */
export interface Exclusion {
  exercise_id: string
  exercise_name: string
  reason: 'asked' | 'hurts'
  created_at: string
}

interface Reply {
  ok?: boolean
  error?: string
  excluded?: boolean
}

const ok = <T>(value: T): Result<T> => ({ ok: true, data: value })
const fail = (kind: DataFailure['kind'], message?: string): Result<never> => ({
  ok: false,
  error: message === undefined ? { kind } : { kind, message },
})

/** A function's answer: done, a refusal, or (signed out, not enrolled, anything unknown) a failure. */
const outcome = <T extends object>(
  res: Result<Reply | null>,
  done: (reply: Reply) => T,
): Result<Outcome<T>> => {
  if (!res.ok) return res
  const reply = res.data
  if (reply?.ok) return ok({ done: true, ...done(reply) })
  const code = String(reply?.error ?? 'unexpected answer')
  if (code === 'not_signed_in') return fail('signed_out')
  if (code === 'not_enrolled') return fail('not_enrolled')
  if (REFUSALS.includes(code)) return ok({ done: false, reason: code as Refusal })
  return fail('error', code)
}

const nothing = (): object => ({})

const isExclusion = (row: unknown): row is Exclusion => {
  if (typeof row !== 'object' || row === null) return false
  const r = row as Record<string, unknown>
  return (
    typeof r.exercise_id === 'string' &&
    typeof r.exercise_name === 'string' &&
    (r.reason === 'asked' || r.reason === 'hurts') &&
    typeof r.created_at === 'string'
  )
}

export const createExerciseApi = (rpc: Rpc, query: Query) => {
  /** Append a rating; `excluded` says the exercise is now left out (a `hurts` reason does that). */
  const rateExercise = async (
    exerciseId: string,
    rating: Rating,
    reasons: readonly ReasonCode[],
    note: string | null,
  ): Promise<Result<Outcome<{ excluded: boolean }>>> =>
    outcome(
      await rpc<Reply>('rate_exercise', {
        exercise_id: exerciseId,
        rating,
        reasons: [...reasons],
        note: note?.trim() ? note.trim() : null,
      }),
      (r) => ({ excluded: r.excluded === true }),
    )

  /** Never again: from the next block on. */
  const excludeExercise = async (exerciseId: string): Promise<Result<Outcome>> =>
    outcome(await rpc<Reply>('exclude_exercise', { exercise_id: exerciseId }), nothing)

  /** Restore an excluded exercise. */
  const includeExercise = async (exerciseId: string): Promise<Result<Outcome>> =>
    outcome(await rpc<Reply>('include_exercise', { exercise_id: exerciseId }), nothing)

  /** Swap the slot to one of its stored options for the rest of the block. The caller reloads the plan. */
  const swapExercise = async (slot: SlotRef, exerciseId: string): Promise<Result<Outcome>> =>
    outcome(
      await rpc<Reply>('swap_exercise', {
        block_id: slot.block_id,
        day_index: slot.day_index,
        slot_index: slot.slot_index,
        exercise_id: exerciseId,
      }),
      nothing,
    )

  /** Undo the slot's swap: the exercise the coach planned is back. The caller reloads the plan. */
  const unswapExercise = async (slot: SlotRef): Promise<Result<Outcome>> =>
    outcome(
      await rpc<Reply>('unswap_exercise', {
        block_id: slot.block_id,
        day_index: slot.day_index,
        slot_index: slot.slot_index,
      }),
      nothing,
    )

  /** The excluded exercises, newest first. */
  const loadExclusions = async (): Promise<Result<Exclusion[]>> => {
    const res = await query<unknown[]>((c) =>
      c
        .from('exercise_exclusions')
        .select('exercise_id,exercise_name,reason,created_at')
        .order('created_at', { ascending: false }),
    )
    if (!res.ok) return res
    return ok((res.data ?? []).filter(isExclusion))
  }

  return {
    rateExercise,
    excludeExercise,
    includeExercise,
    swapExercise,
    unswapExercise,
    loadExclusions,
  }
}

export const exerciseApi = createExerciseApi(data.rpc, data.query)

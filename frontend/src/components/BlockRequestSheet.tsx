// Plan, "Ask for a new block" and "What the coach used for this block": one lazy chunk, opened from the Plan tab.
// The app never runs the coach: a request is recorded (`request_new_block`) and the next scheduled run builds it.
import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { type BlockRequestStatus, createBlockRequestApi } from '../blockRequestApi'
import { BLOCK_REQUESTED, blockRequestRefused } from '../constants/copy'
import { type DataFailure, data } from '../data'
import { SHEET_TITLE_ID } from '../sheets'
import type { BlockRequestReason, CoachInputs } from '../types'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'

export interface NewBlockSheetProps {
  /** `handleFailure`: true when the app has acted on the failure. */
  onFailure: (failure: DataFailure) => boolean
  onClose: () => void
}

type View =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; status: BlockRequestStatus }
  | { kind: 'requested' }

const REASONS: readonly { value: BlockRequestReason; label: string }[] = [
  { value: 'too_hard', label: 'Too hard' },
  { value: 'too_easy', label: 'Too easy' },
  { value: 'wrong_equipment', label: 'Wrong equipment' },
  { value: 'other', label: 'Something else' },
]
const REASON_WORDS: Record<BlockRequestReason, string> = {
  too_hard: 'it was too hard',
  too_easy: 'it was too easy',
  wrong_equipment: 'it used the wrong equipment',
  other: 'something else',
}
// The form's labels (`GOALS`, `EXPERIENCE_OPTIONS` in onboarding/model.ts), copied: importing that module would split
// it into a shared chunk of its own. BlockRequestSheet.test.tsx keeps the two equal.
export const GOAL_LABELS: Readonly<Record<string, string>> = {
  powerbuilding: 'Strength and size',
  hypertrophy: 'Build muscle',
  strength: 'Get stronger',
  fat_loss: 'Lean out',
  maintenance: 'Maintain',
  general_fitness: 'General fitness',
}
export const EXPERIENCE_LABELS: Readonly<Record<string, string>> = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
}
const LOAD_FAILED = 'Could not check your requests. Try again in a moment.'
const SEND_FAILED = 'Could not send your request. Try again in a moment.'

const api = createBlockRequestApi(data.rpc)

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`)

/** The sheet: the reason picker and the budget left, or the pending state once a request is open. */
export const NewBlockSheet = ({ onFailure, onClose }: NewBlockSheetProps): JSX.Element => {
  const [view, setView] = useState<View>({ kind: 'loading' })
  const [reason, setReason] = useState<BlockRequestReason | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const load = async (): Promise<void> => {
    setView({ kind: 'loading' })
    const res = await api.status()
    if (res.ok) {
      setView(res.data.open ? { kind: 'requested' } : { kind: 'ready', status: res.data })
      return
    }
    if (onFailure(res.error)) return
    setView({ kind: 'failed' })
  }
  // Read once when the sheet opens.
  useEffect(() => {
    void load()
  }, [])

  // The limit the server reported when the sheet opened (only `ready` can send).
  const limitNow = view.kind === 'ready' ? view.status.limit : 0
  const send = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const res = await api.request(reason)
    setBusy(false)
    if (!res.ok) {
      if (!onFailure(res.error)) setError(SEND_FAILED)
      return
    }
    if (res.data.requested) setView({ kind: 'requested' })
    else setError(blockRequestRefused(res.data.refusal, limitNow) ?? SEND_FAILED)
  }

  const heading = (
    <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
      Ask for a new block
    </h2>
  )
  if (view.kind === 'loading') {
    return (
      <>
        {heading}
        <p class="text-sm text-text-muted">Loading…</p>
      </>
    )
  }
  if (view.kind === 'failed') {
    return (
      <div class="flex flex-col gap-3">
        {heading}
        <p role="alert" class="text-sm text-danger-soft">
          {LOAD_FAILED}
        </p>
        <Button full onClick={() => void load()}>
          Try again
        </Button>
      </div>
    )
  }
  if (view.kind === 'requested') {
    return (
      <div class="flex flex-col gap-3">
        {heading}
        <p role="status" class="text-sm text-text-primary">
          {BLOCK_REQUESTED}
        </p>
        <p class="text-sm text-text-secondary">
          Keep training on this block until then. What you log stays in your history.
        </p>
        <Button full variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>
    )
  }
  const { left, limit } = view.status
  return (
    <div class="flex flex-col gap-3">
      {heading}
      <p class="text-sm text-text-secondary">
        The coach builds a new block for you, usually within a day. It replaces this one from the
        day it arrives. What you log stays in your history.
      </p>
      <fieldset class="flex flex-col gap-2">
        <legend class="text-sm text-text-secondary">Why? (optional)</legend>
        <div class="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <Chip
              key={r.value}
              selected={reason === r.value}
              onClick={() => setReason(reason === r.value ? null : r.value)}
            >
              {r.label}
            </Chip>
          ))}
        </div>
      </fieldset>
      <p class="text-caption text-text-muted">
        You can ask {times(limit)} in 30 days. {left === 0 ? 'None left now.' : `${left} left.`}
      </p>
      {error && (
        <p role="alert" class="text-sm text-danger-soft">
          {error}
        </p>
      )}
      {left === 0 && !error && (
        <p class="text-sm text-text-secondary">{blockRequestRefused('limit_reached', limit)}</p>
      )}
      <Button full variant="primary" disabled={busy || left === 0} onClick={() => void send()}>
        {busy ? 'Sending…' : 'Ask for a new block'}
      </Button>
    </div>
  )
}

export interface CoachInputsSheetProps {
  inputs: CoachInputs
  onClose: () => void
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const labelOf = (labels: Readonly<Record<string, string>>, v: unknown): string | null =>
  typeof v === 'string' && Object.hasOwn(labels, v) ? (labels[v] ?? null) : null
const isReason = (v: unknown): v is BlockRequestReason =>
  typeof v === 'string' && Object.hasOwn(REASON_WORDS, v)

/** One line per input the block was built from; a missing or malformed value is left out. */
const inputLines = (inputs: CoachInputs): { term: string; value: string }[] => {
  const p = inputs.profile ?? {}
  const lines: { term: string; value: string }[] = []
  const add = (term: string, value: string | null): void => {
    if (value !== null) lines.push({ term, value })
  }
  add('Goal', labelOf(GOAL_LABELS, p.goal))
  add('Experience', labelOf(EXPERIENCE_LABELS, p.experience))
  const low = num(p.days_min)
  const high = num(p.days_max)
  add(
    'Days a week',
    low === null || high === null ? null : low === high ? `${low}` : `${low} to ${high}`,
  )
  const minutes = num(p.session_minutes)
  add('Workout length', minutes === null ? null : `Up to ${minutes} minutes`)
  const equipment = num(p.equipment_count)
  add('Equipment', equipment === null ? null : `${equipment} item${equipment === 1 ? '' : 's'}`)
  const adherence = num(inputs.adherence)
  add(
    'Workouts done last block',
    adherence === null ? null : `${Math.round(Math.min(adherence, 1) * 100)}% of planned`,
  )
  const effort = num(inputs.avg_effort)
  add('Average effort', effort === null ? null : `${effort} of 5`)
  add(
    'Exercises chosen by',
    inputs.planner === 'model'
      ? 'The coach'
      : inputs.planner === 'fallback'
        ? 'The standard planner'
        : null,
  )
  if (inputs.request) {
    const r = inputs.request.reason
    add('You asked for this block', isReason(r) ? `Because ${REASON_WORDS[r]}` : 'No reason given')
  }
  return lines
}

// The notes reach only the model (the prompt); injuries filter the exercises for both the model and the planner.
const MODEL_CAPTION = 'Your notes and injuries were used too, as you wrote them in your profile.'
const PLANNER_CAPTION =
  'Your injuries were used too, to leave out exercises that conflict with them.'

/** "What the coach used for this block": the stored summary, in words. Nothing here is sent anywhere. */
export const CoachInputsSheet = ({ inputs, onClose }: CoachInputsSheetProps): JSX.Element => {
  const lines = inputLines(inputs)
  return (
    <div class="flex flex-col gap-3">
      <h2 id={SHEET_TITLE_ID} class="text-lg font-semibold text-text-primary">
        What the coach used for this block
      </h2>
      {lines.length === 0 ? (
        <p class="text-sm text-text-secondary">Nothing was recorded for this block.</p>
      ) : (
        <dl class="flex flex-col gap-2">
          {lines.map((l) => (
            <div key={l.term} class="flex justify-between gap-3 text-sm">
              <dt class="text-text-secondary">{l.term}</dt>
              <dd class="text-right text-text-primary">{l.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p class="text-caption text-text-muted">
        {inputs.planner === 'model' ? MODEL_CAPTION : PLANNER_CAPTION}
      </p>
      <Button full variant="secondary" onClick={onClose}>
        Close
      </Button>
    </div>
  )
}

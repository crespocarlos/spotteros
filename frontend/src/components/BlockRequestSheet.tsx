// Plan, "Ask for a new block" and "What the coach used for this block", opened from the Plan tab.
// The app never runs the coach: a request is recorded (`request_new_block`) and the next scheduled run builds it.
import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { type BlockRequestStatus, createBlockRequestApi } from '../blockRequestApi'
import { type DataFailure, data } from '../data'
import * as account from '../i18n/en/account'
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

const REASON_VALUES: readonly BlockRequestReason[] = [
  'too_hard',
  'too_easy',
  'wrong_equipment',
  'other',
]
const REASON_WORDS: Record<BlockRequestReason, string> = account.reasonWords
// The form's labels (`GOALS`, `EXPERIENCE_OPTIONS` in onboarding/model.ts), copied: importing that module would pull
// it out of the first-run form's lazy chunk into the entry. BlockRequestSheet.test.tsx keeps the two equal.
export const GOAL_LABELS: Readonly<Record<string, string>> = account.goals
export const EXPERIENCE_LABELS: Readonly<Record<string, string>> = account.experience
const SEND_FAILED = account.sendFailed

const api = createBlockRequestApi(data.rpc)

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
    else setError(account.blockRequestRefused(res.data.refusal, limitNow) ?? SEND_FAILED)
  }

  const heading = (
    <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
      {account.blockRequestTitle}
    </h2>
  )
  if (view.kind === 'loading') {
    return (
      <>
        {heading}
        <p class="text-sm text-text-muted">{account.loading}</p>
      </>
    )
  }
  if (view.kind === 'failed') {
    return (
      <div class="flex flex-col gap-3">
        {heading}
        <p role="alert" class="text-sm text-danger-soft">
          {account.loadFailed}
        </p>
        <Button full onClick={() => void load()}>
          {account.tryAgain}
        </Button>
      </div>
    )
  }
  if (view.kind === 'requested') {
    return (
      <div class="flex flex-col gap-3">
        {heading}
        <p role="status" class="text-sm text-text-primary">
          {account.requested}
        </p>
        <p class="text-sm text-text-secondary">{account.keepTraining}</p>
        <Button full variant="secondary" onClick={onClose}>
          {account.close}
        </Button>
      </div>
    )
  }
  const { left, limit } = view.status
  return (
    <div class="flex flex-col gap-3">
      {heading}
      <p class="text-sm text-text-secondary">{account.blockRequestIntro}</p>
      <fieldset class="flex flex-col gap-2">
        <legend class="text-sm text-text-secondary">{account.why}</legend>
        <div class="flex flex-wrap gap-2">
          {REASON_VALUES.map((value) => (
            <Chip
              key={value}
              selected={reason === value}
              onClick={() => setReason(reason === value ? null : value)}
            >
              {account.blockRequestReasons[value]}
            </Chip>
          ))}
        </div>
      </fieldset>
      <p class="text-caption text-text-muted">{account.budget(limit, left)}</p>
      {error && (
        <p role="alert" class="text-sm text-danger-soft">
          {error}
        </p>
      )}
      {left === 0 && !error && (
        <p class="text-sm text-text-secondary">
          {account.blockRequestRefused('limit_reached', limit)}
        </p>
      )}
      <Button full variant="primary" disabled={busy || left === 0} onClick={() => void send()}>
        {busy ? account.sending : account.send}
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
  add(account.goalTerm, labelOf(GOAL_LABELS, p.goal))
  add(account.experienceTerm, labelOf(EXPERIENCE_LABELS, p.experience))
  const low = num(p.days_min)
  const high = num(p.days_max)
  add(account.daysTerm, low === null || high === null ? null : account.daysRange(low, high))
  const minutes = num(p.session_minutes)
  add(account.lengthTerm, minutes === null ? null : account.minutes(minutes))
  const equipment = num(p.equipment_count)
  add(account.equipmentTerm, equipment === null ? null : account.items(equipment))
  const adherence = num(inputs.adherence)
  add(
    account.adherenceTerm,
    adherence === null ? null : account.percentPlanned(Math.round(Math.min(adherence, 1) * 100)),
  )
  const effort = num(inputs.avg_effort)
  add(account.effortTerm, effort === null ? null : account.effortOf5(effort))
  add(
    account.chosenByTerm,
    inputs.planner === 'model'
      ? account.chosenByModel
      : inputs.planner === 'fallback'
        ? account.chosenByPlanner
        : null,
  )
  if (inputs.request) {
    const r = inputs.request.reason
    add(account.askedTerm, isReason(r) ? account.because(REASON_WORDS[r]) : account.noReason)
  }
  return lines
}

/** "What the coach used for this block": the stored summary, in words. Nothing here is sent anywhere. */
export const CoachInputsSheet = ({ inputs, onClose }: CoachInputsSheetProps): JSX.Element => {
  const lines = inputLines(inputs)
  return (
    <div class="flex flex-col gap-3">
      <h2 id={SHEET_TITLE_ID} class="text-lg font-semibold text-text-primary">
        {account.inputsTitle}
      </h2>
      {lines.length === 0 ? (
        <p class="text-sm text-text-secondary">{account.inputsNothing}</p>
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
        {inputs.planner === 'model' ? account.modelCaption : account.plannerCaption}
      </p>
      <Button full variant="secondary" onClick={onClose}>
        {account.close}
      </Button>
    </div>
  )
}

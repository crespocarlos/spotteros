// The Feedback of one exercise (the `exerciseOptions` sheet, a lazy chunk): Swap it for the rest of the
// block with one of the alternatives the coach stored, Rate it, or leave it out from the next block
// (Never again). Every call goes through `exerciseApi` (also lazy); a failure changes nothing on screen
// but a message, and goes through `handleFailure` first. An exercise saved without an `id` (a block
// from before ids) is rated by the id its name maps to (`idForName`, the app's generated map).
import type { JSX } from 'preact'
import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import type { Result } from '../data'
import {
  type Exclusion,
  exerciseApi,
  type Outcome,
  type Rating,
  REASON_CODES,
  type ReasonCode,
  type Refusal,
} from '../exerciseApi'
import { logger } from '../logger'
import { undoRefusedText, undoSwap } from '../planActions'
import { SHEET_TITLE_ID, type SheetProps } from '../sheets'
import type { Exercise } from '../types'
import { Button } from '../ui/Button'
import { Chip } from '../ui/Chip'
import { Field } from '../ui/Field'
import { idForName } from '../utils/exerciseKeys'
import { prescriptionLabel } from '../utils/prescription'

export type ExerciseOptionsProps = SheetProps['exerciseOptions'] & { onClose: () => void }

const REASON_LABELS: Record<ReasonCode, string> = {
  hurts: 'Hurts',
  no_equipment: 'No equipment',
  too_hard: 'Too hard',
  too_easy: 'Too easy',
  dont_like: "Don't like it",
  unclear: 'Unclear',
}

const RATINGS: { value: Rating; label: string }[] = [
  { value: 1, label: 'Good' },
  { value: 0, label: 'OK' },
  { value: -1, label: 'Not for me' },
]

const REFUSAL_TEXT: Partial<Record<Refusal, string>> = {
  stale_block: 'Your plan has changed. Loading the new one.',
  excluded: 'That exercise is left out of your plan.',
  already_on_day: 'That exercise is already in this workout.',
  note_too_long: 'The note is too long: 500 characters at most.',
  unknown_exercise: 'You can rate this or leave it out once your plan gets its daily update.',
}

/** The unresolved name's reason, shared by Swap and Rate. */
const NOT_IN_LIST = "This exercise isn't in the coach's list"

/** Why an alternative is offered (`match`, written by the coach). */
const MATCH_LABEL: Record<NonNullable<Exercise['match']>, string> = {
  movement: 'Same movement',
  muscle: 'Same muscles',
}

const MAX_NOTE = 500

/** A thumb, up or down; OK is a level line. Drawn here so the entry's icon set stays small. */
const RatingMark = ({ value }: { value: Rating }): JSX.Element => (
  <svg
    viewBox="0 0 24 24"
    aria-hidden="true"
    class={`h-6 w-6 ${value === -1 ? 'rotate-180' : ''}`}
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
  >
    {value === 0 ? (
      <path d="M5 12h14" />
    ) : (
      <path d="M7 10v10H4V10h3zm0 0 4-7a2 2 0 0 1 3 2l-1 4h5a2 2 0 0 1 2 2l-2 7a2 2 0 0 1-2 2H7" />
    )}
  </svg>
)

/** One alternative: name, why it is offered, equipment, its sets x reps and the muscles. */
const OptionCard = ({
  option,
  pending,
  disabled,
  onPick,
}: {
  option: Exercise
  pending: boolean
  disabled: boolean
  onPick: () => void
}): JSX.Element => (
  <button
    type="button"
    disabled={disabled || pending}
    aria-busy={pending ? true : undefined}
    onClick={onPick}
    class="flex min-h-11 w-full flex-col gap-1 rounded-card border border-border bg-surface-2 px-4 py-3 text-left transition-colors duration-(--duration-fast) ease-out hover:border-accent disabled:opacity-50"
  >
    <span class="flex items-start justify-between gap-2">
      <span class="text-sm font-semibold text-text-primary">{option.name}</span>
      {pending ? (
        <span
          aria-hidden="true"
          class="mt-0.5 h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-accent border-t-transparent"
        />
      ) : (
        option.match && (
          <span class="mt-0.5 shrink-0 rounded-pill border border-accent-hover px-2 text-caption text-accent-hover">
            {MATCH_LABEL[option.match]}
          </span>
        )
      )}
    </span>
    <span class="text-caption text-text-secondary">
      {[option.machine, prescriptionLabel(option.prescription)].filter(Boolean).join(' · ')}
    </span>
    {(option.muscle_groups?.length ?? 0) > 0 && (
      <span class="flex flex-wrap gap-1">
        {option.muscle_groups?.map((m) => (
          <span
            key={m}
            class="rounded-pill border border-border px-2 text-caption text-text-secondary"
          >
            {m.replaceAll('-', ' ')}
          </span>
        ))}
      </span>
    )}
  </button>
)

/** Swap, Rate and Never again for one exercise. */
export const ExerciseOptionsSheet = ({
  exercise,
  blockId,
  dayIds,
  swapLocked,
  onChanged,
  onFailure,
  onNotice,
  onClose,
}: ExerciseOptionsProps): JSX.Element => {
  const [excluded, setExcluded] = useState<ReadonlySet<string>>(new Set())
  const [pending, setPending] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [rating, setRating] = useState<Rating | null>(null)
  const [reasons, setReasons] = useState<ReasonCode[]>([])
  const [note, setNote] = useState('')
  const [saved, setSaved] = useState('')
  const [rateError, setRateError] = useState('')
  const rateCall = useRef(0)
  const [leftOut, setLeftOut] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const swapRef = useRef<HTMLHeadingElement>(null)

  // The id every call uses: the stored one, or the one the name maps to (undefined while the map
  // loads, null when the name maps to nothing: rating and Never again then say why they are off).
  const [found, setFound] = useState<string | null | undefined>(undefined)
  const id = exercise.id || found || undefined
  const unknown = !exercise.id && found === null
  useEffect(() => {
    if (exercise.id) return
    let active = true
    idForName(exercise.name).then(
      (value) => {
        if (active) setFound(value)
      },
      (error: unknown) => {
        logger.warn('ids', error)
        if (active) setFound(null)
      },
    )
    return () => {
      active = false
    }
  }, [exercise.id, exercise.name])

  const slot =
    blockId !== undefined && exercise.day_index !== undefined && exercise.slot_index !== undefined
      ? { block_id: blockId, day_index: exercise.day_index, slot_index: exercise.slot_index }
      : null
  // Stored by the coach (or by enriching a block saved before): a list, possibly empty.
  const stored = slot ? exercise.swapOptions : undefined
  const options = (stored ?? []).filter(
    (o) => o.id !== undefined && !excluded.has(o.id) && !dayIds.includes(o.id),
  )
  // Why this exercise cannot be swapped now: the workout in progress locks it, or no option is left.
  const whyNoSwap =
    swapLocked ||
    (options.length === 0 ? 'There is no other exercise to swap to in this block.' : null)
  const canSwap = whyNoSwap === null

  useEffect(() => {
    let active = true
    void exerciseApi.loadExclusions().then((res) => {
      if (!active) return
      if (!res.ok) {
        if (!onFailure(res.error)) logger.warn('exclusions', res.error)
        return
      }
      setExcluded(new Set(res.data.map((x) => x.exercise_id)))
      if (id && res.data.some((x) => x.exercise_id === id)) setLeftOut(true)
    })
    return () => {
      active = false
    }
  }, [id, onFailure])

  /** A failure or refusal: a message, `handleFailure` first, and a reload when the block changed. */
  const settle = <T extends object>(res: Result<Outcome<T>>): ({ done: true } & T) | null => {
    if (!res.ok) {
      if (!onFailure(res.error))
        setMessage(
          res.error.kind === 'offline'
            ? 'No connection. Nothing changed.'
            : "Couldn't save that. Nothing changed: try again.",
        )
      return null
    }
    if (!res.data.done) {
      setMessage(
        REFUSAL_TEXT[res.data.reason] ?? 'That is not available any more. Nothing changed.',
      )
      if (res.data.reason === 'stale_block') onChanged()
      return null
    }
    setMessage('')
    return res.data
  }

  const undo = (): Promise<void> =>
    undoSwap(
      { blockId, reloadPlan: onChanged, handleFailure: onFailure, notify: onNotice },
      exercise,
    )

  const pick = async (option: Exercise): Promise<void> => {
    if (!slot || !option.id || pending) return
    setPending(option.id)
    const res = await exerciseApi.swapExercise(slot, option.id)
    setPending(null)
    if (!settle(res)) return
    onClose()
    onChanged()
    onNotice(`Swapped for ${option.name}`, () => void undo())
  }

  const unswapNow = async (): Promise<void> => {
    if (!slot || pending) return
    setPending('undo')
    const res = await exerciseApi.unswapExercise(slot)
    setPending(null)
    if (res.ok && !res.data.done && res.data.reason === 'already_on_day') {
      setMessage(undoRefusedText(exercise))
      return
    }
    if (!settle(res)) return
    onClose()
    onChanged()
  }

  const showSwap = (): void => {
    swapRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    swapRef.current?.focus()
  }

  /**
   * Save a rating. The buttons and chips show the choice at once; when the save fails they go back
   * to what they showed before (`before`), unless a later tap has moved on, and "Couldn't save" sits
   * beside the buttons. A failure the app handled (a sign-out) shows nothing of its own.
   */
  const rate = async (
    value: Rating,
    nextReasons: ReasonCode[],
    text: string | null,
    before: { rating: Rating | null; reasons: ReasonCode[] },
  ) => {
    if (!id) return
    const call = ++rateCall.current
    setSaved('')
    setRateError('')
    const res = await exerciseApi.rateExercise(id, value, nextReasons, text)
    if (res.ok && res.data.done) {
      if (res.data.excluded) setLeftOut(true)
      if (call === rateCall.current) setSaved(text ? 'Note saved.' : 'Saved.')
      return
    }
    // A block not yet enriched: the server does not know this exercise as the person's until the
    // daily update. Not an error: the choice stays on screen and a neutral line says when it opens.
    if (res.ok && !res.data.done && res.data.reason === 'unknown_exercise') {
      if (call === rateCall.current) setSaved(REFUSAL_TEXT.unknown_exercise ?? '')
      return
    }
    if (call === rateCall.current) {
      setRating(before.rating)
      setReasons(before.reasons)
    }
    if (!res.ok && onFailure(res.error)) return
    if (res.ok && !res.data.done && res.data.reason === 'note_too_long') {
      setMessage(REFUSAL_TEXT.note_too_long ?? '')
      return
    }
    if (call !== rateCall.current) return
    setRateError("Couldn't save. Try again.")
  }

  const chooseRating = (value: Rating): void => {
    const before = { rating, reasons }
    setRating(value)
    void rate(value, reasons, null, before)
  }

  const toggleReason = (code: ReasonCode): void => {
    if (rating === null) return
    const next = reasons.includes(code) ? reasons.filter((r) => r !== code) : [...reasons, code]
    const before = { rating, reasons }
    setReasons(next)
    void rate(rating, next, null, before)
  }

  const exclude = async (thenSwap: boolean): Promise<void> => {
    if (!id) return
    setPending('exclude')
    const res = settle(await exerciseApi.excludeExercise(id))
    setPending(null)
    if (!res) return
    setConfirming(false)
    setLeftOut(true)
    if (thenSwap) showSwap()
  }

  const hurts = reasons.includes('hurts') && leftOut
  const swapNote =
    unknown && options.length === 0
      ? `${NOT_IN_LIST}, so it has no alternatives.`
      : stored === undefined
        ? "Alternatives aren't ready for this block yet."
        : options.length === 0
          ? 'Nothing else fits this slot right now.'
          : null
  // Rating and Never again need an id: none while the name map loads, or for a name it does not know.
  const noId = id === undefined
  const choiceBox =
    'flex flex-col items-center justify-center gap-1 rounded-control border text-sm transition-colors duration-(--duration-fast) ease-out disabled:border-border disabled:text-text-muted'

  return (
    <div class="flex flex-col gap-section-gap">
      <header>
        <p class="text-caption font-semibold uppercase tracking-wide text-text-muted">Feedback</p>
        <h2 id={SHEET_TITLE_ID} class="text-lg font-semibold text-text-primary">
          {exercise.name}
        </h2>
        <p class="text-sm text-text-secondary">{prescriptionLabel(exercise.prescription)}</p>
        {exercise.swappedFrom && (
          <div class="mt-2 flex items-center justify-between gap-2">
            <p class="text-sm text-text-secondary">Swapped from {exercise.swappedFrom.name}</p>
            <Button
              variant="ghost"
              loading={pending === 'undo'}
              disabled={!!swapLocked}
              onClick={() => void unswapNow()}
            >
              Undo swap
            </Button>
          </div>
        )}
      </header>

      {message && (
        <p role="alert" class="text-sm text-danger-soft">
          {message}
        </p>
      )}

      <section aria-labelledby="options-swap" class="flex flex-col gap-2">
        <h3
          id="options-swap"
          ref={swapRef}
          tabIndex={-1}
          class="text-sm font-semibold text-text-primary outline-none"
        >
          Swap for the rest of this block
        </h3>
        {swapNote ? (
          <p class="text-sm text-text-muted">{swapNote}</p>
        ) : (
          <>
            {swapLocked && <p class="text-sm text-warning-soft">{swapLocked}</p>}
            {options.map((o) => (
              <OptionCard
                key={o.id}
                option={o}
                pending={pending === o.id}
                disabled={!!swapLocked || (pending !== null && pending !== o.id)}
                onPick={() => void pick(o)}
              />
            ))}
          </>
        )}
      </section>

      <section aria-labelledby="options-rate" class="flex flex-col gap-2">
        <h3 id="options-rate" class="text-sm font-semibold text-text-primary">
          How was it?
        </h3>
        {unknown && (
          <p class="text-sm text-text-secondary">{`${NOT_IN_LIST}, so it can't be rated or left out.`}</p>
        )}
        <div class="grid grid-cols-3 gap-2">
          {RATINGS.map((r) => (
            <button
              key={r.value}
              type="button"
              aria-pressed={rating === r.value}
              disabled={noId}
              onClick={() => chooseRating(r.value)}
              class={`${choiceBox} min-h-14 ${
                rating === r.value
                  ? 'border-accent-hover bg-accent/20 text-text-primary'
                  : 'border-text-muted text-text-primary'
              }`}
            >
              <RatingMark value={r.value} />
              {r.label}
            </button>
          ))}
        </div>
        {rateError ? (
          <p role="alert" class="text-caption text-danger-soft">
            {rateError}
          </p>
        ) : (
          saved && (
            <p role="status" class="text-caption text-text-muted">
              {saved}
            </p>
          )
        )}
        {rating !== null && (
          <>
            <fieldset class="flex flex-col gap-2">
              <legend class="text-sm text-text-secondary">Anything to add? (optional)</legend>
              <div class="flex flex-wrap gap-2">
                {REASON_CODES.map((code) => (
                  <Chip
                    key={code}
                    selected={reasons.includes(code)}
                    tone={code === 'hurts' ? 'danger' : 'accent'}
                    onClick={() => toggleReason(code)}
                  >
                    {REASON_LABELS[code]}
                  </Chip>
                ))}
              </div>
            </fieldset>
            {hurts && (
              <div role="status" class="flex flex-col gap-2 rounded-card bg-surface-2 p-3">
                <p class="text-sm text-text-primary">
                  {exercise.name} is left out from your next block.
                  {whyNoSwap ? ` ${whyNoSwap}` : ''}
                </p>
                {canSwap && (
                  <Button variant="primary" onClick={showSwap}>
                    Swap now
                  </Button>
                )}
              </div>
            )}
            <form
              class="flex flex-col gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void rate(rating, reasons, note, { rating, reasons })
              }}
            >
              <Field id="options-note" label="Note for your coach (optional)">
                {(control) => (
                  <textarea
                    {...control}
                    rows={2}
                    maxLength={MAX_NOTE}
                    value={note}
                    onInput={(e) => setNote(e.currentTarget.value)}
                  />
                )}
              </Field>
              <Button type="submit" variant="secondary" disabled={!note.trim()}>
                Save note
              </Button>
            </form>
          </>
        )}
      </section>

      <section aria-labelledby="options-never" class="flex flex-col gap-2">
        <h3 id="options-never" class="sr-only">
          Never again
        </h3>
        {leftOut && !hurts ? (
          <p role="status" class="text-sm text-text-secondary">
            Left out from your next block. Restore it in Settings.
          </p>
        ) : !leftOut && confirming ? (
          <div class="flex flex-col gap-2 rounded-card border border-border p-3">
            <p class="text-sm text-text-primary">
              {exercise.name} will be left out from your next block.{' '}
              {whyNoSwap
                ? `This block keeps it. ${whyNoSwap}`
                : 'This block keeps it unless you swap it.'}
            </p>
            {canSwap && (
              <Button full loading={pending === 'exclude'} onClick={() => void exclude(true)}>
                Swap it now
              </Button>
            )}
            <Button
              full
              variant={canSwap ? 'secondary' : 'danger'}
              loading={!canSwap && pending === 'exclude'}
              onClick={() => void exclude(false)}
            >
              Leave it out from my next block
            </Button>
            <Button full variant="ghost" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          !leftOut && (
            <button
              type="button"
              disabled={noId}
              onClick={() => setConfirming(true)}
              class={`${choiceBox} min-h-11 w-full border-danger font-semibold text-danger-soft hover:bg-surface-2`}
            >
              Never again
            </button>
          )
        )}
      </section>
    </div>
  )
}

const EXCLUDED_REASON: Record<Exclusion['reason'], string> = {
  asked: 'You chose Never again',
  hurts: 'You said it hurts',
}

/** Settings, "Excluded exercises": what every next block leaves out, by stored name, with Restore. */
export const ExcludedExercises = ({
  onFailure,
  onClose,
}: SheetProps['excludedExercises'] & { onClose: () => void }): JSX.Element => {
  const [items, setItems] = useState<Exclusion[] | null>(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [pending, setPending] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const alive = useRef(true)

  const load = useCallback((): void => {
    setLoadFailed(false)
    void exerciseApi.loadExclusions().then((res) => {
      if (!alive.current) return
      if (res.ok) setItems(res.data)
      else if (!onFailure(res.error)) setLoadFailed(true)
    })
  }, [onFailure])

  useEffect(() => {
    alive.current = true
    load()
    return () => {
      alive.current = false
    }
  }, [load])

  const restore = async (item: Exclusion): Promise<void> => {
    if (pending) return
    setPending(item.exercise_id)
    const res = await exerciseApi.includeExercise(item.exercise_id)
    setPending(null)
    if (res.ok && res.data.done) {
      setItems((list) => list?.filter((x) => x.exercise_id !== item.exercise_id) ?? null)
      setMessage(`${item.exercise_name} can come back from your next block.`)
      return
    }
    if (!res.ok && onFailure(res.error)) return
    setMessage(
      !res.ok && res.error.kind === 'offline'
        ? 'No connection. Nothing changed.'
        : "Couldn't restore it. Nothing changed: try again.",
    )
  }

  return (
    <div class="flex flex-col gap-section-gap">
      <header>
        <h2 id={SHEET_TITLE_ID} class="text-lg font-semibold text-text-primary">
          Excluded exercises
        </h2>
        <p class="text-sm text-text-secondary">
          Your next blocks leave these out. Restore one to let it come back.
        </p>
      </header>
      {message && (
        <p role="status" class="text-sm text-text-secondary">
          {message}
        </p>
      )}
      {items === null ? (
        loadFailed ? (
          <div role="alert" class="flex flex-col gap-2">
            <p class="text-sm text-danger-soft">Couldn't load your excluded exercises.</p>
            <Button variant="secondary" onClick={load}>
              Try again
            </Button>
          </div>
        ) : (
          <p role="status" class="text-sm text-text-muted">
            Loading…
          </p>
        )
      ) : items.length === 0 ? (
        <p class="rounded-card bg-surface-2 p-4 text-sm text-text-secondary">
          No excluded exercises. To leave one out, open its Feedback and choose Never again.
        </p>
      ) : (
        <ul class="flex flex-col gap-2">
          {items.map((item) => (
            <li
              key={item.exercise_id}
              class="flex items-center gap-3 rounded-card border border-border px-4 py-2"
            >
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="break-words text-sm font-semibold text-text-primary">
                  {item.exercise_name}
                </span>
                <span class="text-caption text-text-muted">{EXCLUDED_REASON[item.reason]}</span>
              </span>
              <Button
                variant="secondary"
                class="shrink-0"
                loading={pending === item.exercise_id}
                disabled={pending !== null && pending !== item.exercise_id}
                aria-label={`Restore ${item.exercise_name}`}
                onClick={() => void restore(item)}
              >
                Restore
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button full variant="secondary" onClick={onClose}>
        Close
      </Button>
    </div>
  )
}

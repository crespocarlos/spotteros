import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { useControl, useSetsRow } from '../hooks/useSetsRow'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as session from '../i18n/en/session'
import type { Exercise, LoggingKind, SetRow } from '../types'
import { isBarbell } from '../utils/plates'
import type { LoadSuggestion } from '../utils/progression'
import {
  type Control,
  clampReps,
  clampSeconds,
  controlKey,
  lastSummary,
  REPS_MAX,
  REPS_MIN,
  SECONDS_MAX,
  SECONDS_MIN,
  type SetEntry,
  stepReps,
  stepSeconds,
  targetLabel,
  WEIGHT_MIN,
  weightStepper,
} from '../utils/setEntries'
import { setsStore } from '../utils/setsStore'
import { displayWeight, formatWeight, kgFrom, type WeightUnit } from '../utils/units'
import { PlateLine } from './PlateLine'

/** The steppers of the editor sheet are bigger than the ones that correct a confirmed set. */
const LARGE_STEP = 'min-h-14 min-w-14 text-2xl'
const LARGE_INPUT = 'min-h-14 text-2xl'

const STEP_CLASS =
  'flex min-h-11 min-w-11 items-center justify-center text-lg font-semibold text-text-primary transition-colors duration-(--duration-fast) ease-out focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-border/60 disabled:text-text-muted disabled:opacity-50'

/** "62.5" or "8": typed text as a number, or null while it is not one yet ("", ".", "6,"). */
const parseNumber = (text: string): number | null => {
  const t = text.trim().replace(',', '.')
  return /^(\d+\.?\d*|\.\d+)$/.test(t) ? Number(t) : null
}

/** The minus sign on a stepper's button (a symbol, not a word). */
const MINUS = '−'

interface StepperProps {
  /** What the stepper changes; names the buttons. */
  what: keyof typeof session.stepperWhat
  /** Names the input: "Weight in kg", "Reps", "Seconds". */
  label: string
  /** The weight's unit, shown while the input is empty. */
  placeholder?: string
  /** The exercise and set, for the accessible names. */
  who: string
  value: number
  min: number
  max: number
  /** The keyboard the phone shows. */
  mode: 'decimal' | 'numeric'
  step: (value: number, direction: 1 | -1) => number
  clamp: (value: number) => number
  onChange: (value: number) => void
  large?: boolean
}

/** A minus button, a number input and a plus button: direct typing and 44 px steps. */
const Stepper = ({
  what,
  label,
  placeholder,
  who,
  value,
  min,
  max,
  mode,
  step,
  clamp,
  onChange,
  large = false,
}: StepperProps): JSX.Element => {
  // The text while the input has focus, so "6." can be typed; the stored number otherwise.
  const [text, setText] = useState<string | null>(null)
  const whatWord = session.stepperWhat[what]
  return (
    <div class="flex w-full items-stretch overflow-hidden rounded-control border border-border bg-surface">
      <button
        type="button"
        class={`${STEP_CLASS} ${large ? LARGE_STEP : ''}`}
        aria-label={session.stepperDecrease(whatWord, who)}
        disabled={value <= min}
        onClick={() => onChange(step(value, -1))}
      >
        <span aria-hidden="true">{MINUS}</span>
      </button>
      <input
        type="text"
        inputMode={mode}
        enterKeyHint="done"
        autoComplete="off"
        aria-label={session.stepperInput(label, who)}
        placeholder={placeholder}
        class={`min-h-11 min-w-0 flex-1 bg-transparent text-center text-input font-semibold text-text-primary focus-visible:ring-2 focus-visible:ring-accent-hover ${large ? LARGE_INPUT : ''}`}
        value={text ?? (what === 'weight' && value === 0 ? '' : String(value))}
        onFocus={(e) => e.currentTarget.select()}
        onInput={(e) => {
          const typed = e.currentTarget.value
          setText(typed)
          const n = parseNumber(typed)
          if (n === null) return
          const clamped = clamp(n)
          if (clamped !== n) setText(String(clamped))
          onChange(clamped)
        }}
        onBlur={() => setText(null)}
      />
      <button
        type="button"
        class={`${STEP_CLASS} ${large ? LARGE_STEP : ''}`}
        aria-label={session.stepperIncrease(whatWord, who)}
        disabled={value >= max}
        onClick={() => onChange(step(value, 1))}
      >
        <span aria-hidden="true">+</span>
      </button>
    </div>
  )
}

type Patch = Partial<Pick<Control, 'weight' | 'reps' | 'seconds' | 'weighted'>>

/**
 * The steppers of one set or of the whole exercise, by kind: weight and reps; reps alone for a
 * bodyweight exercise (with an "Add weight" toggle for a weighted variation); seconds alone for a
 * hold. They wrap onto two lines on a narrow screen.
 */
const Steppers = ({
  who,
  kind,
  value,
  unit,
  showWeight,
  onChange,
  large = false,
}: {
  who: string
  kind: LoggingKind
  /** Kilograms, as stored; the weight stepper shows and takes them in `unit`. */
  value: Control
  unit: WeightUnit
  /** The weight stepper is on: always for weight and reps, by the toggle for bodyweight, never for a hold. */
  showWeight: boolean
  onChange: (patch: Patch) => void
  /** One large stepper per line (the editor sheet); otherwise the steppers share a row. */
  large?: boolean
}): JSX.Element => {
  const weight = weightStepper(unit)
  return (
    <div
      class={`grid items-end gap-x-3 gap-y-2 ${
        large
          ? 'grid-cols-1'
          : showWeight
            ? 'grid-cols-[repeat(auto-fit,minmax(8.5rem,1fr))]'
            : 'grid-cols-2'
      }`}
    >
      {showWeight && (
        <div class="flex flex-col gap-1 text-caption text-text-secondary">
          <span>{session.stepperWeight(unit)}</span>
          <Stepper
            what="weight"
            label={session.stepperWeightIn(unit)}
            placeholder={unit}
            who={who}
            value={displayWeight(value.weight, unit)}
            min={WEIGHT_MIN}
            max={weight.max}
            mode="decimal"
            step={weight.step}
            clamp={weight.clamp}
            large={large}
            onChange={(v) => onChange({ weight: kgFrom(v, unit) })}
          />
        </div>
      )}
      {kind === 'time' ? (
        <div class="flex flex-col gap-1 text-caption text-text-secondary">
          <span>{session.stepperSeconds}</span>
          <Stepper
            what="seconds"
            label={session.stepperSeconds}
            who={who}
            value={value.seconds}
            min={SECONDS_MIN}
            max={SECONDS_MAX}
            mode="numeric"
            step={stepSeconds}
            clamp={clampSeconds}
            large={large}
            onChange={(v) => onChange({ seconds: v })}
          />
        </div>
      ) : (
        <div class="flex flex-col gap-1 text-caption text-text-secondary">
          <span>{session.stepperReps}</span>
          <Stepper
            what="reps"
            label={session.stepperReps}
            who={who}
            value={value.reps}
            min={REPS_MIN}
            max={REPS_MAX}
            mode="numeric"
            step={stepReps}
            clamp={clampReps}
            large={large}
            onChange={(v) => onChange({ reps: v })}
          />
        </div>
      )}
    </div>
  )
}

interface SetsPanelProps {
  storageKey: string
  rowKey: string
  exercise: Exercise
  last: readonly SetRow[] | undefined
  suggestion?: LoadSuggestion | undefined
}

/**
 * The controls of one exercise, in the editor sheet the value pill opens: one set of steppers for the
 * whole exercise (prefilled from last time, at the suggested weight when there is one) by kind, the
 * suggested weight and why, the target and last time. They change only the sets not confirmed yet.
 * "Edit a set" is the quiet way to correct a confirmed set.
 */
export const SetsPanel = ({
  storageKey,
  rowKey,
  exercise,
  last,
  suggestion,
}: SetsPanelProps): JSX.Element => {
  const row = useSetsRow(storageKey, rowKey)
  const { kind, ctl } = useControl(storageKey, rowKey, exercise, last, suggestion)
  const unit = useWeightUnit()
  const [editing, setEditing] = useState(false)
  const target = targetLabel(exercise, kind)
  const previous = lastSummary(last, kind, unit)
  const confirmed = row.flatMap((entry, i) => (entry?.done ? [{ entry, i }] : []))
  const showWeight = kind === 'weight_reps' || (kind === 'reps' && ctl.weighted)

  const setControl = (patch: Patch): void =>
    setsStore.update(controlKey(rowKey), (prev) => [
      { ...ctl, ...(prev[0] ?? {}), ...patch, done: false },
    ])
  const editSet = (index: number, patch: Patch): void =>
    setsStore.update(rowKey, (prev) =>
      prev.map((e, i): SetEntry | null => {
        if (i !== index || !e) return e
        const { weighted: _ignored, ...rest } = patch
        return { ...e, ...rest }
      }),
    )

  return (
    <section class="flex flex-col gap-2" aria-label={session.panel(exercise.name)}>
      <Steppers
        who={exercise.name}
        kind={kind}
        value={ctl}
        unit={unit}
        showWeight={showWeight}
        onChange={setControl}
        large
      />
      {kind === 'weight_reps' && isBarbell(exercise) && (
        <PlateLine weightKg={ctl.weight} unit={unit} />
      )}
      {kind === 'reps' && (
        <button
          type="button"
          aria-pressed={ctl.weighted}
          onClick={() => setControl({ weighted: !ctl.weighted })}
          class="min-h-11 self-start rounded-control px-1 text-sm font-semibold text-accent-hover focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-border/60"
        >
          {ctl.weighted ? session.removeWeight : session.addWeight}
        </button>
      )}
      {suggestion && (
        <p class="text-caption text-text-secondary">
          {session.suggested(formatWeight(suggestion.weightKg, unit), suggestion.reason)}
        </p>
      )}
      <p class="text-caption text-text-secondary">
        {target && session.target(target)}
        {previous ? session.lastTime(previous) : session.firstTime}
      </p>
      {confirmed.length > 0 && (
        <button
          type="button"
          aria-expanded={editing}
          onClick={() => setEditing((v) => !v)}
          class="min-h-11 self-start rounded-control px-1 text-sm font-semibold text-accent-hover focus-visible:ring-2 focus-visible:ring-accent-hover active:bg-border/60"
        >
          {editing ? session.doneEditing : session.editSet}
        </button>
      )}
      {editing &&
        confirmed.map(({ entry, i }) => (
          <div key={i} class="flex flex-col gap-1">
            <p class="text-caption font-semibold text-text-primary">{session.setNumber(i + 1)}</p>
            <Steppers
              who={session.setOf(exercise.name, i + 1)}
              kind={kind}
              value={{
                weight: entry.weight,
                reps: entry.reps,
                seconds: entry.seconds ?? 0,
                weighted: entry.weight > 0,
              }}
              unit={unit}
              showWeight={kind === 'weight_reps' || (kind === 'reps' && entry.weight > 0)}
              onChange={(patch) => editSet(i, patch)}
            />
          </div>
        ))}
    </section>
  )
}

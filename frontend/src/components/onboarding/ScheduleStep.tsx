import type { JSX } from 'preact'
import { Field } from '../../ui/Field'
import { FormSection } from '../../ui/FormSection'
import { Segmented } from '../../ui/Segmented'
import { Select } from '../../ui/Select'
import { FieldError, invalidProps, leftGroup } from './FieldError'
import {
  DAY_OPTIONS,
  isFlexible,
  MAX_DAYS,
  pickDays,
  SESSION_LENGTHS,
  type StepProps,
  toggleFlexible,
} from './model'

const daysSummary = (min: string, max: string): string => {
  if (!min) return 'Pick the number of days you can train.'
  return min === max
    ? `Exactly ${min} ${min === '1' ? 'day' : 'days'} a week.`
    : `${min} ${min === '1' ? 'day' : 'days'} a week, up to ${max} when it suits you.`
}

export const ScheduleStep = ({ values, errors, set, update, blur }: StepProps): JSX.Element => {
  const flexible = isFlexible(values)
  const everyDay = values.daysMin === String(MAX_DAYS)
  return (
    <FormSection title="Schedule">
      <fieldset
        {...invalidProps('days', errors.days)}
        tabIndex={-1}
        onFocusOut={(e) => leftGroup(e) && blur('days')}
        class="min-w-0 rounded-control outline-none"
      >
        <legend class="text-sm text-text-secondary">
          Days per week
          <span class="text-caption font-normal text-text-muted"> (required)</span>
        </legend>
        <div class="mt-label-gap">
          <Segmented
            label="Days per week"
            options={DAY_OPTIONS}
            value={values.daysMin ? Number(values.daysMin) : null}
            onChange={(n) => update(pickDays(values, n), 'days')}
          />
        </div>
        <label class="mt-label-gap flex min-h-11 cursor-pointer items-center gap-3 text-sm text-text-secondary">
          <input
            type="checkbox"
            checked={flexible}
            disabled={!values.daysMin || everyDay}
            onChange={() => update(toggleFlexible(values), 'days')}
            aria-describedby={everyDay ? 'days-flexible-hint' : undefined}
            class="h-5 w-5 accent-accent"
          />
          <span>
            My week is flexible
            {everyDay && (
              <span id="days-flexible-hint" class="block text-caption text-text-muted">
                Already every day
              </span>
            )}
          </span>
        </label>
        <p class="mt-hint-gap text-caption text-text-muted">
          {daysSummary(values.daysMin, values.daysMax)}
        </p>
        <FieldError id="days" message={errors.days} />
      </fieldset>

      <Field
        id="field-sessionMinutes"
        label="Workout length"
        required
        error={errors.sessionMinutes}
        hint="The longest a workout can take, warm-up included."
      >
        {(control) => (
          <Select
            {...control}
            value={values.sessionMinutes}
            onChange={(e) => set('sessionMinutes', e.currentTarget.value)}
            onBlur={() => blur('sessionMinutes')}
          >
            <option value="">Select workout length…</option>
            {SESSION_LENGTHS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
        )}
      </Field>
    </FormSection>
  )
}

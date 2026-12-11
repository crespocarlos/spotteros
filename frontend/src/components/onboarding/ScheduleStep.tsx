import type { JSX } from 'preact'
import * as onboarding from '../../i18n/en/onboarding'
import * as session from '../../i18n/en/session'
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
  if (!min) return onboarding.pickDays
  return min === max
    ? onboarding.exactlyDays(Number(min))
    : onboarding.upToDays(Number(min), Number(max))
}

export const ScheduleStep = ({ values, errors, set, update, blur }: StepProps): JSX.Element => {
  const flexible = isFlexible(values)
  const everyDay = values.daysMin === String(MAX_DAYS)
  return (
    <FormSection title={onboarding.stepSchedule}>
      <fieldset
        {...invalidProps('days', errors.days)}
        tabIndex={-1}
        onFocusOut={(e) => leftGroup(e) && blur('days')}
        class="min-w-0 rounded-control outline-none"
      >
        <legend class="text-sm text-text-secondary">
          {onboarding.daysLabel}
          <span class="text-caption font-normal text-text-muted">{` ${session.required}`}</span>
        </legend>
        <div class="mt-label-gap">
          <Segmented
            label={onboarding.daysLabel}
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
            {onboarding.flexible}
            {everyDay && (
              <span id="days-flexible-hint" class="block text-caption text-text-muted">
                {onboarding.everyDay}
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
        label={onboarding.lengthLabel}
        required
        error={errors.sessionMinutes}
        hint={onboarding.lengthHint}
      >
        {(control) => (
          <Select
            {...control}
            value={values.sessionMinutes}
            onChange={(e) => set('sessionMinutes', e.currentTarget.value)}
            onBlur={() => blur('sessionMinutes')}
          >
            <option value="">{onboarding.lengthPlaceholder}</option>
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

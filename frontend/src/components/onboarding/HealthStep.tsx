import type { JSX } from 'preact'
import { DISCLAIMER } from '../../constants/copy'
import type { InjuryTag } from '../../types'
import { Chip } from '../../ui/Chip'
import { Field } from '../../ui/Field'
import { FormSection } from '../../ui/FormSection'
import { FieldError, invalidProps } from './FieldError'
import { INJURY_OPTIONS, MAX_NOTE, type StepProps } from './model'

const toggled = <T extends string>(list: T[], item: T): T[] =>
  list.includes(item) ? list.filter((x) => x !== item) : [...list, item]

export const HealthStep = ({ values, errors, set, blur }: StepProps): JSX.Element => {
  const note = (
    key: 'injuryNote' | 'avoidNote' | 'favouritesNote' | 'remarks',
    label: string,
    placeholder: string,
  ) => (
    <Field id={`field-${key}`} label={label}>
      {(control) => (
        <textarea
          {...control}
          value={values[key]}
          onInput={(e) => set(key, e.currentTarget.value)}
          onBlur={() => blur('notes')}
          rows={2}
          maxLength={MAX_NOTE}
          placeholder={placeholder}
        />
      )}
    </Field>
  )
  return (
    <FormSection title="Health and notes">
      <div class="flex flex-col gap-label-gap">
        <p class="text-sm text-text-secondary">Injuries or limitations</p>
        <div class="flex flex-wrap gap-2">
          {INJURY_OPTIONS.map((option) => (
            <Chip
              key={option.value}
              selected={values.injuries.includes(option.value)}
              tone="warning"
              onClick={() => set('injuries', toggled<InjuryTag>(values.injuries, option.value))}
            >
              {option.label}
            </Chip>
          ))}
        </div>
        <FieldError id="injuries" message={errors.injuries} />
      </div>
      {note('injuryNote', 'Details', 'e.g. right shoulder pain overhead')}

      {note('avoidNote', 'Exercises to avoid', 'e.g. push-ups, pull-ups')}
      {note('favouritesNote', 'Favourite exercises', 'e.g. barbell bench press, Romanian deadlift')}
      {note('remarks', 'Other remarks', 'Anything else for the coach…')}
      <div {...invalidProps('notes', errors.notes)} tabIndex={-1} class="outline-none">
        <FieldError id="notes" message={errors.notes} />
      </div>
      <p class="text-caption text-text-muted">{DISCLAIMER}</p>
    </FormSection>
  )
}

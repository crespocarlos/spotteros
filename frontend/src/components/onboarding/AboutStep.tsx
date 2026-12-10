import type { JSX } from 'preact'
import { FormSection } from '../../ui/FormSection'
import { ChoiceCards } from './ChoiceCards'
import { EXPERIENCE_OPTIONS, GOALS, type StepProps } from './model'

export const AboutStep = ({ values, errors, set, blur }: StepProps): JSX.Element => (
  <FormSection title="About you">
    <ChoiceCards
      id="experience"
      label="Experience level"
      options={EXPERIENCE_OPTIONS}
      value={values.experience}
      error={errors.experience}
      onChange={(v) => set('experience', v)}
      onBlur={() => blur('experience')}
    />
    <ChoiceCards
      id="goal"
      label="What do you want from training?"
      options={GOALS}
      value={values.goal}
      error={errors.goal}
      onChange={(v) => set('goal', v)}
      onBlur={() => blur('goal')}
    />
  </FormSection>
)

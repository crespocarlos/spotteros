import type { JSX } from 'preact'
import * as onboarding from '../../i18n/en/onboarding'
import { FormSection } from '../../ui/FormSection'
import { ChoiceCards } from './ChoiceCards'
import { EXPERIENCE_OPTIONS, GOALS, type StepProps } from './model'

export const AboutStep = ({ values, errors, set, blur }: StepProps): JSX.Element => (
  <FormSection title={onboarding.stepAbout}>
    <ChoiceCards
      id="experience"
      label={onboarding.experienceLabel}
      options={EXPERIENCE_OPTIONS}
      value={values.experience}
      error={errors.experience}
      onChange={(v) => set('experience', v)}
      onBlur={() => blur('experience')}
    />
    <ChoiceCards
      id="goal"
      label={onboarding.goalLabel}
      options={GOALS}
      value={values.goal}
      error={errors.goal}
      onChange={(v) => set('goal', v)}
      onBlur={() => blur('goal')}
    />
  </FormSection>
)

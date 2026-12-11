import type { JSX } from 'preact'
import * as account from '../i18n/en/account'
import { FormSection } from '../ui/FormSection'

export type ScreeningAnswer = 'yes' | 'no'

interface HealthScreeningProps {
  answer: ScreeningAnswer | null
  acknowledged: boolean
  onAnswerChange: (answer: ScreeningAnswer) => void
  onAcknowledgedChange: (acknowledged: boolean) => void
}

const OPTIONS: { value: ScreeningAnswer; label: string }[] = [
  { value: 'yes', label: account.screeningYes },
  { value: 'no', label: account.screeningNo },
]

/**
 * The health question on the terms screen. It never blocks: a "yes" shows the advice to see a doctor and the
 * one tick the screen then needs. The answer lives in this screen's state only; nothing about it is stored.
 */
export const HealthScreening = ({
  answer,
  acknowledged,
  onAnswerChange,
  onAcknowledgedChange,
}: HealthScreeningProps): JSX.Element => (
  <div class="text-left">
    <FormSection title={account.screeningTitle} required>
      <p id="screening-question" class="text-sm text-text-primary">
        {account.screeningQuestion}
      </p>
      <div role="radiogroup" aria-labelledby="screening-question" class="grid grid-cols-2 gap-2">
        {OPTIONS.map((option) => (
          <label key={option.value} class="block cursor-pointer">
            <input
              type="radio"
              name="screening"
              value={option.value}
              checked={answer === option.value}
              onChange={() => onAnswerChange(option.value)}
              class="peer sr-only"
            />
            <span class="flex min-h-11 items-center justify-center rounded-control border border-border px-4 text-sm font-medium text-text-primary peer-checked:border-2 peer-checked:border-accent peer-checked:bg-accent/10 peer-focus-visible:ring-2 peer-focus-visible:ring-accent-hover">
              {option.label}
            </span>
          </label>
        ))}
      </div>
      <div aria-live="polite" class="flex flex-col gap-field-gap">
        {answer === 'yes' && (
          <>
            <p class="rounded-control bg-warning/20 px-4 py-3 text-sm text-warning-soft">
              {account.screeningAdvice}
            </p>
            <label class="flex min-h-11 items-start gap-3 text-sm text-text-primary">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(e) => onAcknowledgedChange(e.currentTarget.checked)}
                class="mt-0.5 h-6 w-6 shrink-0 accent-accent"
              />
              <span>{account.screeningAck}</span>
            </label>
          </>
        )}
      </div>
    </FormSection>
  </div>
)

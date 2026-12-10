import type { JSX } from 'preact'
import { STEPS } from './model'

/** "Step 2 of 4" with the step's name and a bar of four segments, the finished and current ones filled. */
export const StepProgress = ({ step }: { step: number }): JSX.Element => {
  const label = `Step ${step + 1} of ${STEPS.length}`
  return (
    <div class="pb-4">
      <p class="text-sm font-semibold text-text-primary">
        {label}
        <span class="font-normal text-text-secondary">: {STEPS[step]?.title}</span>
      </p>
      <div
        role="progressbar"
        aria-label="Onboarding progress"
        aria-valuemin={1}
        aria-valuemax={STEPS.length}
        aria-valuenow={step + 1}
        aria-valuetext={label}
        class="mt-label-gap flex gap-1.5"
      >
        {STEPS.map((s, i) => (
          <span
            key={s.id}
            data-filled={i <= step ? 'true' : 'false'}
            class={`h-1.5 flex-1 rounded-pill ${i <= step ? 'bg-accent' : 'bg-surface-2'}`}
          />
        ))}
      </div>
    </div>
  )
}

// What the "How to" slot shows while its chunk loads and when the chunk cannot be loaded. It stays
// out of the sheet's own chunk (and out of the slot map, which is only wiring).
import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import * as workout from '../i18n/en/workout'
import { SHEET_TITLE_ID } from '../sheets'
import type { Exercise } from '../types'
import { Button } from '../ui/Button'

const Title = ({ exercise }: { exercise: Exercise }): JSX.Element => (
  <h2 id={SHEET_TITLE_ID} class="text-lg font-semibold text-text-primary">
    {exercise.name}
  </h2>
)

/** While the sheet's chunk loads. */
export const GuidancePlaceholder = ({ exercise }: { exercise: Exercise }): JSX.Element => (
  <>
    <Title exercise={exercise} />
    <div class="mt-4 h-24 animate-pulse rounded-control bg-surface-2" />
  </>
)

/** The chunk is not on the device and there is no connection (or it is stale). */
export const GuidanceLoadError = ({
  exercise,
  label,
  onAction,
  onClose,
}: {
  exercise: Exercise
  label: string
  onAction: () => void
  onClose: () => void
}): JSX.Element => (
  <>
    <Title exercise={exercise} />
    <p class="mt-3 text-sm text-text-secondary">{workout.howToOffline}</p>
    <div class="mt-4 flex flex-col gap-3">
      <Button full onClick={onAction}>
        {label}
      </Button>
      <Button full variant="secondary" onClick={onClose}>
        {app.close}
      </Button>
    </div>
  </>
)

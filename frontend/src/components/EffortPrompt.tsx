import type { JSX } from 'preact'
import { NEW_PR } from '../constants/copy'
import { SHEET_TITLE_ID } from '../sheets'
import { Button } from '../ui/Button'

interface EffortSummary {
  minutes: number
  done: number
  total: number
  /** Replaces "Workout logged" when a past workout is rated from the history. */
  label?: string
  /** The exercises that set a personal record in this workout. */
  records?: string[]
}

interface EffortPromptProps {
  sessionId: number
  summary: EffortSummary
  onRate: (id: number, effort: number | null) => void
  onClose: () => void
}

const EMOJI: { value: number; label: string; icon: string }[] = [
  { value: 1, label: 'Easy', icon: '😴' },
  { value: 2, label: 'Light', icon: '😐' },
  { value: 3, label: 'Moderate', icon: '💪' },
  { value: 4, label: 'Hard', icon: '🔥' },
  { value: 5, label: 'Max', icon: '💀' },
]

/** The content of the `effort` sheet slot: what was just logged, then how hard it felt. */
export const EffortPrompt = ({
  sessionId,
  summary,
  onRate,
  onClose,
}: EffortPromptProps): JSX.Element => {
  const rate = (effort: number | null): void => {
    onRate(sessionId, effort)
    onClose()
  }

  return (
    <>
      <p class="motion-summary-in mb-1 text-center text-sm text-success-soft">
        {summary.label ?? 'Workout logged'}
        {summary.minutes > 0 ? ` · ${summary.minutes} min` : ''} · {summary.done}/{summary.total}{' '}
        {summary.total === 1 ? 'exercise' : 'exercises'}
      </p>
      {summary.records && summary.records.length > 0 && (
        <p class="mb-1 text-center text-sm text-text-secondary" data-records>
          <span aria-hidden="true">★ </span>
          {NEW_PR}: {summary.records.join(', ')}
        </p>
      )}
      <h2 id={SHEET_TITLE_ID} class="mb-1 text-center text-base font-semibold text-text-primary">
        How was that workout?
      </h2>
      <p class="mb-6 text-center text-caption text-text-muted">
        Effort is how hard the workout felt: 1 is easy, 5 is as hard as you can go.
      </p>

      <div class="mb-6 flex justify-around">
        {EMOJI.map((e) => (
          <button
            key={e.value}
            type="button"
            onClick={() => rate(e.value)}
            class="flex min-h-11 flex-col items-center gap-1 rounded-control px-3 py-2 transition-colors duration-(--duration-fast) ease-out hover:bg-surface-2 active:bg-surface-2"
          >
            <span class="text-3xl">{e.icon}</span>
            <span class="text-caption text-text-secondary">{e.label}</span>
          </button>
        ))}
      </div>

      <Button full variant="secondary" onClick={() => rate(null)}>
        Skip
      </Button>
    </>
  )
}

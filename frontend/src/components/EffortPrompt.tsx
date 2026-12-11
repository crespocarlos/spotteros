import type { JSX } from 'preact'
import * as common from '../i18n/en/common'
import * as workout from '../i18n/en/workout'
import { formatList } from '../i18n/format'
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

export interface EffortPromptProps {
  sessionId: number
  summary: EffortSummary
  onRate: (id: number, effort: number | null) => void
  onClose: () => void
}

const ICONS = ['😴', '😐', '💪', '🔥', '💀']

const EMOJI: { value: number; label: string; icon: string }[] = ICONS.map((icon, i) => ({
  value: i + 1,
  label: workout.effortLabels[i] ?? String(i + 1),
  icon,
}))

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
        {summary.label ?? workout.effortLogged}
        {summary.minutes > 0 ? workout.effortMinutes(summary.minutes) : ''}
        {workout.effortCount(summary.done, summary.total)}
      </p>
      {summary.records && summary.records.length > 0 && (
        <p class="mb-1 text-center text-sm text-text-secondary" data-records>
          <span aria-hidden="true">★ </span>
          {workout.effortRecords(common.newPr, formatList(summary.records))}
        </p>
      )}
      <h2 id={SHEET_TITLE_ID} class="mb-1 text-center text-base font-semibold text-text-primary">
        {workout.effortTitle}
      </h2>
      <p class="mb-6 text-center text-caption text-text-muted">{workout.effortHelp}</p>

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
        {workout.skip}
      </Button>
    </>
  )
}

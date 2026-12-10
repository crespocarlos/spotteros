import type { JSX } from 'preact'
import { SHEET_TITLE_ID } from '../sheets'
import { Button } from '../ui/Button'

interface EndWorkoutProps {
  onResume: () => void
  onSave: () => void
  onDiscard: () => void
}

/** Back during a workout: nothing is cleared until one of these three is chosen. */
export const EndWorkout = ({ onResume, onSave, onDiscard }: EndWorkoutProps): JSX.Element => (
  <>
    <h2 id={SHEET_TITLE_ID} class="mb-1 text-center text-base font-semibold text-text-primary">
      End workout?
    </h2>
    <p class="mb-5 text-center text-caption text-text-muted">
      Save logs what you have finished. Discard throws this workout away.
    </p>
    <div class="flex flex-col gap-2">
      <Button full onClick={onResume}>
        Resume
      </Button>
      <Button full variant="secondary" onClick={onSave}>
        Save what I did
      </Button>
      <Button full variant="danger" onClick={onDiscard}>
        Discard
      </Button>
    </div>
  </>
)

interface StaleWorkoutProps {
  dayTitle: string
  startedAt: number
  onResume: () => void
  onDiscard: () => void
}

const clock = (d: Date): string =>
  d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })

/** "today 18:30", "yesterday 18:30" or "Mon 24 Nov 18:30". */
export const describeStart = (startedAt: number, now: number = Date.now()): string => {
  const start = new Date(startedAt)
  const today = new Date(now)
  today.setHours(0, 0, 0, 0)
  const day = new Date(start)
  day.setHours(0, 0, 0, 0)
  const days = Math.round((today.getTime() - day.getTime()) / 86400000)
  if (days === 0) return `today ${clock(start)}`
  if (days === 1) return `yesterday ${clock(start)}`
  const date = start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
  return `${date} ${clock(start)}`
}

/** A stored workout whose timer started more than 8 hours ago. */
export const StaleWorkout = ({
  dayTitle,
  startedAt,
  onResume,
  onDiscard,
}: StaleWorkoutProps): JSX.Element => (
  <>
    <h2 id={SHEET_TITLE_ID} class="mb-1 text-center text-base font-semibold text-text-primary">
      Resume or discard this workout?
    </h2>
    <p class="mb-5 text-center text-caption text-text-muted">
      {dayTitle}, started {describeStart(startedAt)}. Resume restarts the timer from now, so the
      logged time will be short.
    </p>
    <div class="flex flex-col gap-2">
      <Button full onClick={onResume}>
        Resume
      </Button>
      <Button full variant="danger" onClick={onDiscard}>
        Discard
      </Button>
    </div>
  </>
)

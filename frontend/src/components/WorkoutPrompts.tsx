import type { JSX } from 'preact'
import { DAY_MS } from '../../../lib/util/days.ts'
import * as app from '../i18n/en/app'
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
      {app.endTitle}
    </h2>
    <p class="mb-5 text-center text-caption text-text-muted">{app.endBody}</p>
    <div class="flex flex-col gap-2">
      <Button full onClick={onResume}>
        {app.endResume}
      </Button>
      <Button full variant="secondary" onClick={onSave}>
        {app.endSave}
      </Button>
      <Button full variant="danger" onClick={onDiscard}>
        {app.endDiscard}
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
  const days = Math.round((today.getTime() - day.getTime()) / DAY_MS)
  if (days === 0) return app.staleToday(clock(start))
  if (days === 1) return app.staleYesterday(clock(start))
  const date = start.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })
  return app.staleOther(date, clock(start))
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
      {app.staleTitle}
    </h2>
    <p class="mb-5 text-center text-caption text-text-muted">
      {app.staleBody(dayTitle, describeStart(startedAt))}
    </p>
    <div class="flex flex-col gap-2">
      <Button full onClick={onResume}>
        {app.endResume}
      </Button>
      <Button full variant="danger" onClick={onDiscard}>
        {app.endDiscard}
      </Button>
    </div>
  </>
)

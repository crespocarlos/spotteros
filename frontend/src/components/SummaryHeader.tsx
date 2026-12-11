import type { JSX } from 'preact'
import * as progress from '../i18n/en/progress'
import { localDay } from '../stats/localDay'
import { shiftDay, weeklyTarget, weekStart } from '../stats/weeks'
import type { Schedule, SessionRow } from '../types'
import { Card } from '../ui/Card'
import { relativeDay } from '../utils/dates'

interface SummaryHeaderProps {
  sessions: SessionRow[]
  schedule: Schedule
  today: string
  streak: number
  /** Personal records in the last 30 days; null while the sets are loading or failed. */
  records: number | null
}

const Tile = ({
  value,
  label,
  note,
}: {
  value: string
  label: string
  note?: string
}): JSX.Element => (
  <div class="flex min-w-0 flex-col gap-0.5">
    <p class="text-2xl font-bold text-text-primary">{value}</p>
    <p class="text-sm text-text-secondary">{label}</p>
    {note && <p class="text-caption text-text-muted">{note}</p>}
  </div>
)

/** The top of Progress: this week against the plan, the streak, the last workout, the records. */
export const SummaryHeader = ({
  sessions,
  schedule,
  today,
  streak,
  records,
}: SummaryHeaderProps): JSX.Element => {
  const target = weeklyTarget(schedule)
  const thisWeekStart = weekStart(today)
  const days = new Set(
    sessions
      .map((s) => localDay(s.logged_at))
      .filter((d) => d >= thisWeekStart && d <= shiftDay(thisWeekStart, 6)),
  )
  const last = sessions[sessions.length - 1]
  return (
    <section aria-label={progress.summaryLabel} data-testid="progress-summary">
      <Card class="grid grid-cols-2 gap-x-4 gap-y-5 p-4">
        <Tile
          value={progress.weekValue(days.size, target)}
          label={progress.weekLabel}
          note={progress.weekNote}
        />
        <Tile
          value={String(streak)}
          label={progress.streakLabel(streak)}
          note={progress.streakNote}
        />
        <Tile
          value={last ? relativeDay(localDay(last.logged_at) || null, today) : progress.noneYet}
          label={progress.lastLabel}
          {...(last ? { note: last.day } : {})}
        />
        <Tile
          value={records === null ? '–' : String(records)}
          label={progress.recordsLabel(records ?? 0)}
          note={progress.recordsNote}
        />
      </Card>
    </section>
  )
}

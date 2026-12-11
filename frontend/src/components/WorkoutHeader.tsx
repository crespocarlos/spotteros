import type { ComponentChildren, JSX } from 'preact'
import * as workout from '../i18n/en/workout'
import type { Schedule } from '../types'
import { blockLabel } from '../utils/blockLabel'
import { formatDate } from '../utils/dates'

interface WorkoutHeaderProps {
  schedule: Schedule
  userName?: string | undefined
  actions?: ComponentChildren
}

export const WorkoutHeader = ({ schedule, userName, actions }: WorkoutHeaderProps): JSX.Element => {
  const label = blockLabel(schedule.title)

  const fromDate = formatDate(schedule.from_date)
  const toDate = formatDate(schedule.to_date)

  return (
    <header class="px-4 pb-4 pt-6">
      {/* Row 1: name + actions */}
      <div class="flex items-center justify-between">
        <h1 class="text-2xl font-bold text-text-primary">
          {userName ?? blockLabel(schedule.title)}
        </h1>
        {actions && <div class="flex items-center gap-2">{actions}</div>}
      </div>

      {/* Row 2: date range + block label */}
      <div class="mt-1 flex items-baseline justify-between">
        <p class="text-sm text-text-secondary">{workout.dateRange(fromDate, toDate)}</p>
        <p class="text-sm font-semibold uppercase tracking-widest text-text-muted">{label}</p>
      </div>
    </header>
  )
}

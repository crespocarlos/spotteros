import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import type { WeekAdjustment } from '../utils/weekAdjust'
import type { BlockWeek } from '../utils/weekPlan'

/** The one sentence a deload week carries, on Today and Plan. */
export const DELOAD_LINE = app.deloadLine

interface BlockWeekLineProps {
  week: BlockWeek
  adjustment: WeekAdjustment
}

/** "Week 3 of 4", the deload sentence in a lighter week, and what changed from last week. */
export const BlockWeekLine = ({ week, adjustment }: BlockWeekLineProps): JSX.Element => (
  <>
    <p class="text-sm font-semibold text-text-primary">{app.weekOf(week.week, week.weeks)}</p>
    {week.deload && <p class="text-sm text-warning-soft">{DELOAD_LINE}</p>}
    {adjustment !== 'none' && (
      <p class="text-sm text-text-secondary">{app.weekAdjust[adjustment]}</p>
    )}
  </>
)

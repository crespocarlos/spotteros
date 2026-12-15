import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import type { BlockWeek } from '../utils/weekPlan'

/** The one sentence a deload week carries, on Today and Plan. */
export const DELOAD_LINE = app.deloadLine

/** "Week 3 of 4", and the deload sentence in a lighter week. */
export const BlockWeekLine = ({ week }: { week: BlockWeek }): JSX.Element => (
  <>
    <p class="text-sm font-semibold text-text-primary">{app.weekOf(week.week, week.weeks)}</p>
    {week.deload && <p class="text-sm text-warning-soft">{DELOAD_LINE}</p>}
  </>
)

import type { JSX } from 'preact'
import type { BlockWeek } from '../utils/weekPlan'

/** The one sentence a deload week carries, on Today and Plan. */
export const DELOAD_LINE = 'Deload week: lighter on purpose, so you recover before the next block.'

/** "Week 3 of 4", and the deload sentence in a lighter week. */
export const BlockWeekLine = ({ week }: { week: BlockWeek }): JSX.Element => (
  <>
    <p class="text-sm font-semibold text-text-primary">
      Week {week.week} of {week.weeks}
    </p>
    {week.deload && <p class="text-sm text-warning-soft">{DELOAD_LINE}</p>}
  </>
)

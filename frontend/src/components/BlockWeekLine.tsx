import type { JSX } from 'preact'
import * as common from '../i18n/en/common'
import * as plan from '../i18n/en/plan'
import type { WeekAdjustment } from '../utils/weekAdjust'
import type { BlockWeek } from '../utils/weekPlan'

/** The one sentence a deload week carries, on Today and Plan. */
export const DELOAD_LINE = plan.deloadLine

interface BlockWeekLineProps {
  week: BlockWeek
  adjustment: WeekAdjustment
}

/** "Week 3 of 4", the deload sentence in a lighter week, and what changed from last week. */
export const BlockWeekLine = ({ week, adjustment }: BlockWeekLineProps): JSX.Element => (
  <>
    <p class="text-sm font-semibold text-text-primary">{plan.weekOf(week.week, week.weeks)}</p>
    {week.deload && <p class="text-sm text-warning-soft">{DELOAD_LINE}</p>}
    {adjustment !== 'none' && (
      <p class="text-sm text-text-secondary">{common.weekAdjust[adjustment]}</p>
    )}
  </>
)

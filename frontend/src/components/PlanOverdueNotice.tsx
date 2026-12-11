import type { JSX } from 'preact'
import { planOverdue } from '../stats/planOverdue'
import { localToday } from '../utils/dates'
import { lazyComponent } from '../utils/lazyComponent'
import type { PlanOverdueBodyProps } from './PlanOverdueBody'

// The card is its own chunk: the entry is at its budget and most people never see it. A failed load
// shows nothing rather than an error block: the notice is advice, training goes on without it.
const Body = lazyComponent<PlanOverdueBodyProps>(
  () => import('./PlanOverdueBody').then((m) => m.PlanOverdueBody),
  () => null,
  { Error: () => null },
)

/** Shown on Today and Plan when the block ended `OVERDUE_AFTER_DAYS` or more days ago and no new one came. */
export const PlanOverdueNotice = ({ toDate }: { toDate: string }): JSX.Element | null => {
  const today = localToday()
  if (planOverdue({ to_date: toDate }, today) !== 'overdue') return null
  return <Body toDate={toDate} today={today} />
}

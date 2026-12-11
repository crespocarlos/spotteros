import type { JSX } from 'preact'
import {
  PLAN_OVERDUE_SUPPORT_SUBJECT,
  PLAN_OVERDUE_TITLE,
  planOverdueBody,
} from '../constants/copy'
import { Card } from '../ui/Card'
import { relativeDay } from '../utils/dates'
import { supportHref } from '../utils/support'

export interface PlanOverdueBodyProps {
  /** The last day of the block on screen (`to_date`). */
  toDate: string
  today: string
}

/** The calm card that says the next block is late: training goes on, support is one tap away. */
export const PlanOverdueBody = ({ toDate, today }: PlanOverdueBodyProps): JSX.Element => {
  const href = supportHref(PLAN_OVERDUE_SUPPORT_SUBJECT)
  return (
    <Card class="flex flex-col gap-2 p-4">
      <section aria-labelledby="plan-overdue-title" class="flex flex-col gap-1">
        <h2 id="plan-overdue-title" class="text-base font-semibold text-text-primary">
          {PLAN_OVERDUE_TITLE}
        </h2>
        <p class="text-sm text-text-secondary">{planOverdueBody(relativeDay(toDate, today))}</p>
        {href && (
          <a
            href={href}
            class="inline-flex min-h-11 items-center self-start rounded-control text-sm font-semibold text-accent-hover underline active:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent-hover"
          >
            Email support
          </a>
        )}
      </section>
    </Card>
  )
}

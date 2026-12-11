import type { JSX } from 'preact'
import * as session from '../i18n/en/session'
import { Card } from '../ui/Card'
import { relativeDay } from '../utils/dates'
import { supportHref } from '../utils/support'

interface PlanOverdueBodyProps {
  /** The last day of the block on screen (`to_date`). */
  toDate: string
  today: string
}

/** The calm card that says the next block is late: training goes on, support is one tap away. */
export const PlanOverdueBody = ({ toDate, today }: PlanOverdueBodyProps): JSX.Element => {
  const href = supportHref(session.supportSubject)
  return (
    <Card class="flex flex-col gap-2 p-4">
      <section aria-labelledby="plan-overdue-title" class="flex flex-col gap-1">
        <h2 id="plan-overdue-title" class="text-base font-semibold text-text-primary">
          {session.planOverdueTitle}
        </h2>
        <p class="text-sm text-text-secondary">
          {session.planOverdueBody(relativeDay(toDate, today))}
        </p>
        {href && (
          <a
            href={href}
            class="inline-flex min-h-11 items-center self-start rounded-control text-sm font-semibold text-accent-hover underline active:bg-surface-2 focus-visible:ring-2 focus-visible:ring-accent-hover"
          >
            {session.emailSupport}
          </a>
        )}
      </section>
    </Card>
  )
}

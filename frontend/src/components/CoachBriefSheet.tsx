import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import * as common from '../i18n/en/common'
import * as plan from '../i18n/en/plan'
import { SHEET_TITLE_ID } from '../sheets'
import type { Day } from '../types'
import { Button } from '../ui/Button'

interface CoachBriefProps {
  day: Day
  onClose: () => void
}

/** Content of the `brief` slot (the host owns the dialog). */
export const CoachBrief = ({ day, onClose }: CoachBriefProps): JSX.Element => (
  <>
    <p class="mb-1 text-xs font-semibold uppercase tracking-wider text-text-secondary">
      {plan.coachBrief}
    </p>
    <h2 id={SHEET_TITLE_ID} class="mb-4 text-lg font-semibold text-text-primary">
      {day.title}
    </h2>
    <div class="mb-6 rounded-control bg-surface-2 px-4 py-3">
      <p class="text-sm leading-relaxed text-text-primary">{day.coach_brief}</p>
    </div>
    <p class="-mt-4 mb-6 text-caption text-text-muted">{common.coachDisclaimer}</p>
    <Button full variant="secondary" onClick={onClose}>
      {app.close}
    </Button>
  </>
)

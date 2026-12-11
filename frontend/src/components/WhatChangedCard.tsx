import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import * as common from '../i18n/en/common'
import * as plan from '../i18n/en/plan'
import type { Schedule } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { blockLabel } from '../utils/blockLabel'
import { changesSeen, markChangesSeen } from '../utils/blockSeen'
import { coachReasons } from '../utils/coachLines'
import { blockProgress, localToday } from '../utils/dates'

/** A block counts as just started for this many days: later, the reasons are history. */
const FRESH_DAYS = 14

interface WhatChangedCardProps {
  schedule: Schedule
  /** The saved plan before sign-in is confirmed: nothing is written to the device yet. */
  readOnly: boolean
}

/**
 * At the start of a block: what the coach changed after the last one and why, in the words it
 * stored with the block (`coachReasons`: `schedule.adaptations`). It shows only when the block has reasons and is
 * under two weeks old, and goes for good once dismissed.
 */
export const WhatChangedCard = ({
  schedule,
  readOnly,
}: WhatChangedCardProps): JSX.Element | null => {
  const [dismissed, setDismissed] = useState(() => changesSeen(schedule.title))
  const reasons = coachReasons(schedule)
  const started = blockProgress(schedule.from_date, schedule.to_date, localToday()).dayNumber
  if (readOnly || dismissed || reasons.length === 0 || started > FRESH_DAYS) return null
  return (
    <Card class="flex flex-col gap-3 p-4">
      <div>
        <h2 class="text-base font-semibold text-text-primary">{plan.whatChangedTitle}</h2>
        <p class="mt-0.5 text-sm text-text-secondary">
          {plan.whatChangedIntro(blockLabel(schedule.title))}
        </p>
      </div>
      <ul class="flex flex-col gap-2">
        {reasons.map((r) => (
          <li key={r.code} class="text-sm text-text-primary">
            {r.text}
          </li>
        ))}
      </ul>
      <p class="text-caption text-text-muted">{common.coachDisclaimer}</p>
      <div>
        <Button
          variant="ghost"
          onClick={() => {
            markChangesSeen(schedule.title)
            setDismissed(true)
          }}
        >
          {plan.whatChangedGotIt}
        </Button>
      </div>
    </Card>
  )
}

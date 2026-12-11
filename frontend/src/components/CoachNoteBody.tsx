import type { JSX } from 'preact'
import { useId, useState } from 'preact/hooks'
import { COACH_DISCLAIMER } from '../constants/copy'
import type { Schedule } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Collapsible, collapsibleTrigger } from '../ui/Collapsible'

interface CoachNoteBodyProps {
  schedule: Schedule
}

/** Up to this many lines, and this many characters in all, show whole; more open with "Show all". */
const SHORT_LINES = 2
const SHORT_CHARS = 280

/**
 * Plan's card of what the coach wrote for the block: its note, then the reasons stored with it
 * (`schedule.adaptations`, which include what the deload week asks). Long, it shows the first line
 * and opens the rest. Nothing when the block has neither (a lazy chunk, `PlanTab`).
 */
export const CoachNoteBody = ({ schedule }: CoachNoteBodyProps): JSX.Element | null => {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const lines = [
    ...(schedule.coach_note ? [schedule.coach_note] : []),
    ...(schedule.adaptations ?? []).map((a) => a.text),
  ]
  if (lines.length === 0) return null
  const long =
    lines.length > SHORT_LINES || lines.reduce((n, line) => n + line.length, 0) > SHORT_CHARS
  const shown = long ? lines.slice(0, 1) : lines
  const rest = long ? lines.slice(1) : []
  return (
    <Card class="flex flex-col gap-1 p-4">
      <h2 class="text-base font-semibold text-text-primary">Coach's note</h2>
      {shown.map((line) => (
        <p key={line} class="text-sm text-text-secondary">
          {line}
        </p>
      ))}
      {rest.length > 0 && (
        <>
          <Collapsible open={open} id={panel}>
            <div class="flex flex-col gap-1">
              {rest.map((line) => (
                <p key={line} class="text-sm text-text-secondary">
                  {line}
                </p>
              ))}
            </div>
          </Collapsible>
          <div>
            <Button
              variant="ghost"
              {...collapsibleTrigger(open, panel)}
              onClick={() => setOpen((v) => !v)}
            >
              {open ? 'Show less' : `Show all ${lines.length}`}
            </Button>
          </div>
        </>
      )}
      <p class="text-caption text-text-muted">{COACH_DISCLAIMER}</p>
    </Card>
  )
}

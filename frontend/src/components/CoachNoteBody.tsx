import type { JSX } from 'preact'
import { useId, useState } from 'preact/hooks'
import * as coachNote from '../i18n/en/coachNote'
import * as common from '../i18n/en/common'
import type { Schedule } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Collapsible, collapsibleTrigger } from '../ui/Collapsible'
import { coachLines } from '../utils/coachLines'

interface CoachNoteBodyProps {
  schedule: Schedule
}

/** Up to this many lines, and this many characters in all, show whole; more open with "Show all". */
const SHORT_LINES = 2
const SHORT_CHARS = 280

/**
 * Plan's card of what the coach wrote for the block: its note, then the reasons stored with it
 * (`coachLines`, `utils/coachLines.ts`). Long, it shows the first line
 * and opens the rest. Nothing when the block has neither (a lazy chunk, `PlanTab`).
 */
export const CoachNoteBody = ({ schedule }: CoachNoteBodyProps): JSX.Element | null => {
  const [open, setOpen] = useState(false)
  const panel = useId()
  const lines = coachLines(schedule)
  if (lines.length === 0) return null
  const long =
    lines.length > SHORT_LINES || lines.reduce((n, line) => n + line.length, 0) > SHORT_CHARS
  const shown = long ? lines.slice(0, 1) : lines
  const rest = long ? lines.slice(1) : []
  // Keyed by position: two reasons may carry the same text, and the list never reorders.
  return (
    <Card class="flex flex-col gap-1 p-4">
      <h2 class="text-base font-semibold text-text-primary">{coachNote.title}</h2>
      {shown.map((line, i) => (
        <p key={i} class="text-sm text-text-secondary">
          {line}
        </p>
      ))}
      {rest.length > 0 && (
        <>
          <Collapsible open={open} id={panel}>
            <div class="flex flex-col gap-1">
              {rest.map((line, i) => (
                <p key={i} class="text-sm text-text-secondary">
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
              {open ? coachNote.showLess : coachNote.showAll(lines.length)}
            </Button>
          </div>
        </>
      )}
      <p class="text-caption text-text-muted">{common.coachDisclaimer}</p>
    </Card>
  )
}

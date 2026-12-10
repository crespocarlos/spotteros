import type { JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { closeSheet, dismissSheet, type OpenSheet, useOpenSheet } from '../sheets'
import { Sheet } from '../ui/Sheet'
import { sheetExitMs, sheetMotionSupported } from '../utils/motion'
import { panelClassOf, renderSheet } from './sheetSlots'

/** The only sheet dialog for the stats, coach brief, exercise help and workout prompts. */
export const SheetHost = (): JSX.Element => {
  const open = useOpenSheet()
  // While the sheet slides out its content stays drawn, so the panel does not collapse mid-exit.
  // Where the exit cannot animate the sheet is gone at once.
  const leaving = useRef<OpenSheet | null>(null)
  const [, redraw] = useState(0)
  if (open) leaving.current = open
  const animates = sheetMotionSupported()
  useEffect(() => {
    if (open !== null || leaving.current === null) return
    if (!animates) {
      leaving.current = null
      return
    }
    const timer = setTimeout(() => {
      leaving.current = null
      redraw((n) => n + 1)
    }, sheetExitMs())
    return () => clearTimeout(timer)
  }, [open, animates])
  const shown = open ?? (animates ? leaving.current : null)
  return (
    <Sheet
      isOpen={open !== null}
      onClose={dismissSheet}
      contentKey={open}
      panelClass={shown ? panelClassOf(shown) : undefined}
    >
      {shown ? renderSheet(shown, closeSheet) : null}
    </Sheet>
  )
}

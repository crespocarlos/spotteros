import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'

interface StickyActionsProps {
  /** What the bar says above the buttons: a field to fix, a failure. Announced as an alert. */
  message?: string | null | undefined
  children: ComponentChildren
}

/**
 * The action bar at the bottom of a long form page (Save, Next). It is `position: sticky` inside
 * the page scroll, not fixed, so it sits at the bottom of the viewport while the form is longer
 * than the screen and at the end of the form otherwise. With the on-screen keyboard open the
 * layout viewport does not shrink on iOS, so the bar is lifted by the part of it the visual
 * viewport hides and stays usable. It clears the home indicator (`.sticky-actions` in index.css).
 * The page must end with some bottom padding (`pb-6`) so the last field is never under it.
 */
export const StickyActions = ({ message, children }: StickyActionsProps): JSX.Element => {
  const [lift, setLift] = useState(0)
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    const update = (): void =>
      setLift(Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)))
    update()
    vv.addEventListener('resize', update)
    vv.addEventListener('scroll', update)
    return () => {
      vv.removeEventListener('resize', update)
      vv.removeEventListener('scroll', update)
    }
  }, [])
  return (
    <div
      data-sticky-actions
      style={{ bottom: `${lift}px` }}
      class="sticky-actions sticky z-20 -mx-5 flex flex-col gap-2 border-t border-border bg-app-bg px-5 pt-3"
    >
      {message && (
        <p role="alert" class="text-sm text-danger-soft">
          {message}
        </p>
      )}
      <div class="flex gap-3">{children}</div>
    </div>
  )
}

import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { logger } from '../logger'

/** What the button that opens a `Collapsible` spreads: it says whether it is open and what it controls. */
export const collapsibleTrigger = (
  open: boolean,
  id: string,
): { 'aria-expanded': boolean; 'aria-controls': string } => ({
  'aria-expanded': open,
  'aria-controls': id,
})

/** The turn of a trigger's chevron: a transform, in the base duration. */
export const chevronClass = (open: boolean): string =>
  `transition-transform duration-(--duration-base) ease-out ${open ? 'rotate-180' : ''}`

interface CollapsibleProps {
  open: boolean
  /** The id the trigger's `aria-controls` points to (see `collapsibleTrigger`). */
  id: string
  /**
   * Render the content only once it has been open (default): a heavy preview costs nothing until
   * it is wanted, and stays mounted afterwards so closing it keeps its state and animates.
   */
  lazy?: boolean
  /**
   * Mount the content now although it is still closed. The trigger sets it on pointerdown, focus
   * or hover (and the hero card on idle), so by the time `open` flips the content is already laid
   * out and the open animation never includes the mount.
   */
  warm?: boolean
  class?: string
  children: ComponentChildren
}

const WILL_CHANGE = 'grid-template-rows, opacity'
/** Safety net: a panel whose transition never fires (reduced motion, hidden tab) is released. */
const WILL_CHANGE_MAX_MS = 600

/**
 * A panel that opens and closes by animating its grid track from `0fr` to `1fr` with an opacity
 * fade (`.collapsible` in `styles/motion.css`): no JavaScript measuring, and instant under reduced
 * motion. While closed the content is `inert` and hidden from assistive technology. The content
 * is mounted before the animation starts (`warm`, or one frame earlier when it was not warmed), is
 * contained (`contain: layout paint style`) so a frame lays out only the track, and `will-change`
 * is on only while the transition runs. Put any spacing inside the children, not around the panel,
 * so a closed panel takes none.
 */
export const Collapsible = ({
  open,
  id,
  lazy = true,
  warm = false,
  class: className,
  children,
}: CollapsibleProps): JSX.Element => {
  const root = useRef<HTMLDivElement>(null)
  const everOpen = useRef(open)
  if (open) everOpen.current = true
  const mounted = !lazy || everOpen.current || warm
  // Whether the content was already in the DOM when this render started. If so the panel opens in
  // this very render; if not, the content mounts first and `armed` follows one frame later.
  const wasMounted = useRef(mounted && !open)
  const [armed, setArmed] = useState(open)
  useEffect(() => {
    if (!open || armed || wasMounted.current) return
    const frame = requestAnimationFrame(() => setArmed(true))
    return () => cancelAnimationFrame(frame)
  }, [open, armed])
  useEffect(() => {
    wasMounted.current = mounted
  })
  const visible = open && (armed || wasMounted.current)

  const first = useRef(true)
  useEffect(() => {
    const el = root.current
    if (first.current) {
      first.current = false
      return
    }
    if (!el) return
    el.style.willChange = WILL_CHANGE
    // Dev only (stripped from the production build): a mark per open, measured at transitionend,
    // for the Performance panel in Chrome DevTools.
    if (import.meta.env.DEV && open) performance.mark('collapsible:open')
    const release = (e?: Event): void => {
      if (e && e.target !== el) return
      el.style.willChange = ''
      clearTimeout(timer)
      if (import.meta.env.DEV && open) {
        try {
          performance.measure('collapsible:open', 'collapsible:open')
        } catch (error) {
          logger.warn('collapsible', error)
          // The mark is gone (cleared by the page).
        }
      }
    }
    const timer = setTimeout(release, WILL_CHANGE_MAX_MS)
    el.addEventListener('transitionend', release)
    el.addEventListener('transitioncancel', release)
    return () => {
      clearTimeout(timer)
      el.removeEventListener('transitionend', release)
      el.removeEventListener('transitioncancel', release)
    }
  }, [visible, open])

  return (
    <div
      ref={root}
      id={id}
      class={`collapsible ${className ?? ''}`.trim()}
      data-open={visible ? 'true' : 'false'}
    >
      <div class="collapsible-inner min-h-0 overflow-hidden" inert={!open} aria-hidden={!open}>
        {mounted ? children : null}
      </div>
    </div>
  )
}

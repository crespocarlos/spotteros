import type { JSX } from 'preact'
import { useRef } from 'preact/hooks'
import {
  capturePointer,
  DRAG_SLOP_PX,
  DRAG_START_PX,
  releasePointer,
  releaseVelocity,
  type Sample,
} from '../utils/gesture'
import { prefersReducedMotion } from '../utils/motion'
import { canStartDrag, dragOffset, releaseOutcome, type ScrollRegion } from '../utils/swipeDismiss'

interface Options {
  /** Called once when the drag ends past the threshold or as a flick. */
  onDismiss: () => void
  enabled?: boolean
}

type PointerHandler = (e: JSX.TargetedPointerEvent<HTMLElement>) => void

interface Drag {
  pointerId: number
  startX: number
  startY: number
  height: number
  /** The pointer is captured: the drag is under way. */
  moved: boolean
  /** The panel has been moved by the finger (from `DRAG_START_PX`, before the capture). */
  shown: boolean
  samples: Sample[]
}

const SPRING = 'transform var(--duration-base) var(--ease-out)'

// The scrollable ancestors between where the drag started and the panel.
const regionsFrom = (target: Element | null, panel: HTMLElement): ScrollRegion[] => {
  const regions: ScrollRegion[] = []
  for (let el = target; el && el !== panel.parentElement; el = el.parentElement) {
    const overflow = getComputedStyle(el).overflowY
    const scrollable =
      (overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight
    regions.push({ scrollable, scrollTop: el.scrollTop })
    if (el === panel) break
  }
  return regions
}

/**
 * Drag a sheet panel down to dismiss it. Spread `handlers` on the panel and give it `panelRef`;
 * the drag handle carries `touch-action: none` (the rest of the panel keeps normal scrolling).
 * The panel follows the pointer with a transform only; at release it goes if it was pulled 35
 * percent of its height or flicked, and springs back otherwise. A drag that starts inside a region
 * scrolled away from its top is left to the scroll.
 */
export const useSwipeDismiss = ({ onDismiss, enabled = true }: Options) => {
  const panelRef = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)

  const onPointerDown: PointerHandler = (e) => {
    const panel = panelRef.current
    if (!enabled || !panel || drag.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!canStartDrag(regionsFrom(e.target as Element | null, panel))) return
    drag.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      height: panel.getBoundingClientRect().height,
      moved: false,
      shown: false,
      samples: [{ pos: e.clientY, t: performance.now() }],
    }
  }

  const onPointerMove: PointerHandler = (e) => {
    const d = drag.current
    const panel = panelRef.current
    if (!d || !panel || e.pointerId !== d.pointerId) return
    const dy = e.clientY - d.startY
    const dx = Math.abs(e.clientX - d.startX)
    // Along the axis, and clearly more than across it: otherwise it is a scroll or a sideways slip.
    if (!d.moved && (dy < DRAG_START_PX || dx >= dy)) return
    if (!d.moved && dy >= DRAG_SLOP_PX) {
      // Captured only once it is a drag: a plain tap on a button inside keeps its click, even when
      // the finger drifts a few pixels.
      capturePointer(e.currentTarget, e.pointerId)
      d.moved = true
    }
    d.shown = true
    d.samples.push({ pos: e.clientY, t: performance.now() })
    panel.style.transition = 'none'
    panel.style.transform = `translateY(${dragOffset(dy)}px)`
  }

  const finish = (e: JSX.TargetedPointerEvent<HTMLElement>, cancelled: boolean): void => {
    const d = drag.current
    const panel = panelRef.current
    if (!d || !panel || e.pointerId !== d.pointerId) return
    drag.current = null
    releasePointer(e.currentTarget, e.pointerId)
    if (!d.moved) {
      // A tap that drifted: put the panel back where it was.
      if (d.shown) {
        panel.style.transition = prefersReducedMotion() ? 'none' : SPRING
        panel.style.transform = ''
      }
      return
    }
    const dy = e.clientY - d.startY
    const outcome = cancelled
      ? 'spring'
      : releaseOutcome({ dy, height: d.height, velocity: releaseVelocity(d.samples) })
    const still = prefersReducedMotion()
    if (outcome === 'dismiss') {
      // Carry on to the bottom from where the finger left it, then close; `resetPanel` clears this
      // when the sheet opens again.
      panel.style.transition = still ? 'none' : SPRING
      panel.style.transform = 'translateY(100%)'
      onDismiss()
      return
    }
    panel.style.transition = still ? 'none' : SPRING
    panel.style.transform = ''
  }

  /** Forget a drag's inline styles (the sheet opens again at its resting place). */
  const resetPanel = (): void => {
    const panel = panelRef.current
    if (!panel) return
    panel.style.transition = ''
    panel.style.transform = ''
  }

  return {
    panelRef,
    resetPanel,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e: JSX.TargetedPointerEvent<HTMLElement>) => finish(e, false),
      onPointerCancel: (e: JSX.TargetedPointerEvent<HTMLElement>) => finish(e, true),
    },
  }
}

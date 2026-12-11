import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import * as workout from '../i18n/en/workout'
import { Icon } from '../ui/Icon'
import {
  capturePointer,
  DRAG_SLOP_PX,
  DRAG_START_PX,
  ROW_COMMIT_FRACTION,
  releasePointer,
  releaseVelocity,
  type Sample,
} from '../utils/gesture'
import { prefersReducedMotion } from '../utils/motion'
import { canStartSwipe, swipeOffset, swipeOutcome } from '../utils/swipeRow'

interface SwipeRowProps {
  checked: boolean
  /**
   * A swipe was committed: right to left marks done, left to right undoes. Without it the row is a
   * preview that looks the same and does not move.
   */
  onToggle?: (() => void) | undefined
  /**
   * Offer the one-time peek that shows the row can be swiped. It plays once, only after the row
   * has been on screen for `HINT_DELAY_MS` without a touch or a scroll, never under reduced motion.
   */
  hint?: boolean
  /**
   * The one surface of the card (its background classes). It sits on the moving layer, so the
   * green reveal behind it shows while swiping; the radius, border and clipping stay on the wrapper.
   */
  surface?: string
  /** The peek has started: the caller may stop offering it. */
  onHintPlayed?: (() => void) | undefined
  children: ComponentChildren
}

interface Swipe {
  pointerId: number
  startX: number
  startY: number
  width: number
  /** The pointer is captured: the swipe is under way. */
  moved: boolean
  /** The row has been moved by the finger (from `DRAG_START_PX`, before the capture). */
  shown: boolean
  samples: Sample[]
}

/** How long the row must have been on screen, untouched and still, before the peek plays. */
export const HINT_DELAY_MS = 1200

/**
 * True once `hint` is wanted and the element has been visible for `HINT_DELAY_MS` with no scroll
 * or touch in that time. Any scroll or touch restarts the wait; losing visibility cancels it.
 * Without IntersectionObserver the row counts as visible.
 */
const useHintReady = (el: { current: HTMLElement | null }, wanted: boolean): boolean => {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (!wanted || prefersReducedMotion()) {
      setReady(false)
      return
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    let visible = typeof IntersectionObserver === 'undefined'
    const stop = (): void => {
      clearTimeout(timer)
      timer = undefined
    }
    const arm = (): void => {
      stop()
      if (visible) timer = setTimeout(() => setReady(true), HINT_DELAY_MS)
    }
    const watcher =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            (entries) => {
              visible = entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.9)
              arm()
            },
            { threshold: [0, 0.9, 1] },
          )
    if (el.current) watcher?.observe(el.current)
    window.addEventListener('scroll', arm, { passive: true, capture: true })
    document.addEventListener('pointerdown', arm, { passive: true, capture: true })
    arm()
    return () => {
      stop()
      watcher?.disconnect()
      window.removeEventListener('scroll', arm, { capture: true })
      document.removeEventListener('pointerdown', arm, { capture: true })
    }
  }, [el, wanted])
  return wanted && ready
}

const SPRING = 'transform var(--duration-base) var(--ease-out)'

/**
 * A row that can be swiped to complete it: right to left marks done (a green reveal behind it),
 * left to right undoes. The button inside the row always works; this is the fast path. Rules (see
 * `utils/swipeRow.ts`): swipes that start within 24 px of a screen edge are ignored (the system's
 * Back), 35 percent of the width or a flick commits, anything less springs back. Pointer events
 * with `touch-action: pan-y` keep vertical scrolling; the row follows the finger with a transform
 * only. With reduced motion the row does not move at all, the swipe still commits.
 */
export const SwipeRow = ({
  checked,
  onToggle,
  hint = false,
  surface = '',
  onHintPlayed,
  children,
}: SwipeRowProps): JSX.Element => {
  const content = useRef<HTMLDivElement>(null)
  const reveal = useRef<HTMLDivElement>(null)
  const swipe = useRef<Swipe | null>(null)
  const wrapper = useRef<HTMLDivElement>(null)
  // The peek runs once: `peeked` ends it (the animation's end, or the first touch, which also
  // matters because the animation would otherwise sit over the inline styles of the drag).
  const [peeked, setPeeked] = useState(false)
  const peeking = useHintReady(wrapper, hint && !peeked && !!onToggle) && !peeked
  const played = useRef(false)
  useEffect(() => {
    if (peeking && !played.current) {
      played.current = true
      onHintPlayed?.()
    }
  }, [peeking, onHintPlayed])

  const setVisual = (offset: number, width: number, animate: boolean): void => {
    const row = content.current
    const fill = reveal.current
    if (!row || !fill || prefersReducedMotion()) return
    row.style.transition = animate ? SPRING : 'none'
    row.style.transform = offset === 0 ? '' : `translateX(${offset}px)`
    fill.style.transition = animate ? 'opacity var(--duration-base) var(--ease-out)' : 'none'
    fill.style.opacity =
      width > 0 ? String(Math.min(1, Math.abs(offset) / (width * ROW_COMMIT_FRACTION))) : '0'
  }

  const onPointerDown = (e: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    const row = content.current
    if (!onToggle || !row || swipe.current) return
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (!canStartSwipe(e.clientX, document.documentElement.clientWidth || window.innerWidth)) return
    setPeeked(true)
    swipe.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      width: row.getBoundingClientRect().width,
      moved: false,
      shown: false,
      samples: [{ pos: e.clientX, t: performance.now() }],
    }
  }

  const onPointerMove = (e: JSX.TargetedPointerEvent<HTMLDivElement>): void => {
    const s = swipe.current
    if (!s || e.pointerId !== s.pointerId) return
    const dx = e.clientX - s.startX
    const dy = e.clientY - s.startY
    if (!s.moved) {
      if (Math.abs(dx) < DRAG_START_PX && Math.abs(dy) < DRAG_START_PX) return
      // A mostly vertical movement is a scroll, not a swipe: leave it to the page.
      if (Math.abs(dy) > Math.abs(dx)) {
        swipe.current = null
        if (s.shown) setVisual(0, s.width, true)
        return
      }
      if (Math.abs(dx) >= DRAG_SLOP_PX) {
        // Captured only once it is clearly a swipe, so a tap on the button inside keeps its click
        // even when the finger drifts a few pixels.
        capturePointer(e.currentTarget, e.pointerId)
        s.moved = true
      }
    }
    s.shown = true
    s.samples.push({ pos: e.clientX, t: performance.now() })
    setVisual(swipeOffset(dx, s.width, checked), s.width, false)
  }

  const finish = (e: JSX.TargetedPointerEvent<HTMLDivElement>, cancelled: boolean): void => {
    const s = swipe.current
    if (!s || e.pointerId !== s.pointerId) return
    swipe.current = null
    releasePointer(e.currentTarget, e.pointerId)
    if (!s.moved) {
      // A tap that drifted: back to rest.
      if (s.shown) setVisual(0, s.width, true)
      return
    }
    const outcome = cancelled
      ? 'spring'
      : swipeOutcome({
          dx: e.clientX - s.startX,
          width: s.width,
          velocity: releaseVelocity(s.samples),
          checked,
        })
    // Back to rest either way: on a commit the row's own state change (green, or to do again) is
    // what stays on screen.
    setVisual(0, s.width, true)
    if (outcome !== 'spring') onToggle?.()
  }

  return (
    <div
      ref={wrapper}
      data-swipe-row
      class={`row-cv relative overflow-hidden rounded-card border transition-colors duration-(--duration-base) ease-out ${
        checked ? 'border-success/50' : 'border-transparent'
      }`}
    >
      {onToggle && (
        <div
          ref={reveal}
          aria-hidden="true"
          class={`absolute inset-0 flex items-center rounded-[inherit] px-4 text-sm font-semibold text-white opacity-0 ${
            checked ? 'justify-start bg-border' : 'justify-end bg-success'
          } ${peeking ? 'motion-swipe-peek-reveal' : ''}`}
        >
          {checked ? (
            workout.dayUndo
          ) : (
            <span class="flex items-center gap-1">
              <Icon name="check" size={18} />
            </span>
          )}
        </div>
      )}
      <div
        ref={content}
        class={`relative touch-pan-y rounded-[inherit] transition-colors duration-(--duration-base) ease-out ${surface} ${peeking ? 'motion-swipe-peek' : ''}`}
        onAnimationEnd={() => setPeeked(true)}
        {...(onToggle
          ? {
              onPointerDown,
              onPointerMove,
              onPointerUp: (e: JSX.TargetedPointerEvent<HTMLDivElement>) => finish(e, false),
              onPointerCancel: (e: JSX.TargetedPointerEvent<HTMLDivElement>) => finish(e, true),
            }
          : {})}
      >
        {children}
      </div>
    </div>
  )
}

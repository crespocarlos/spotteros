// The rules of swiping an exercise row, as pure functions (the pointer handling is in
// components/SwipeRow.tsx). Swiping right to left marks the exercise done; left to right undoes it.
import { FLICK_VELOCITY, ROW_COMMIT_FRACTION } from './gesture.ts'

/** A swipe that starts this close to a screen edge belongs to the system (iOS back swipe, Android Back). */
export const EDGE_DEAD_ZONE_PX = 24
/** A flick (see `FLICK_VELOCITY`) counts after moving at least this far. */
const FLICK_MIN_PX = 24

export type SwipeOutcome = 'done' | 'undo' | 'spring'

/** A swipe may start unless the finger lands inside either edge dead zone. */
export const canStartSwipe = (startX: number, viewportWidth: number): boolean =>
  startX >= EDGE_DEAD_ZONE_PX && startX <= viewportWidth - EDGE_DEAD_ZONE_PX

/**
 * What a release does. `dx` is the horizontal travel (negative = right to left) and `velocity` the
 * signed speed at release. A swipe in the direction that does nothing (left on a done row, right
 * on a row still to do) springs back.
 */
export const swipeOutcome = (input: {
  dx: number
  width: number
  velocity: number
  checked: boolean
}): SwipeOutcome => {
  const { dx, width, velocity, checked } = input
  if (width <= 0 || dx === 0) return 'spring'
  const wanted = checked ? dx > 0 : dx < 0
  if (!wanted) return 'spring'
  const far = Math.abs(dx) >= width * ROW_COMMIT_FRACTION
  const flick =
    Math.abs(dx) >= FLICK_MIN_PX && Math.abs(velocity) >= FLICK_VELOCITY && velocity * dx > 0
  if (!far && !flick) return 'spring'
  return checked ? 'undo' : 'done'
}

/** How far the row follows the finger: only in the direction that does something, never past the row. */
export const swipeOffset = (dx: number, width: number, checked: boolean): number => {
  const allowed = checked ? Math.max(dx, 0) : Math.min(dx, 0)
  return Math.max(-width, Math.min(width, allowed))
}

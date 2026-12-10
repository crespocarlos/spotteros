// The rules of dragging a sheet down to dismiss it, as pure functions (the pointer handling lives
// in hooks/useSwipeDismiss.ts).

import { FLICK_VELOCITY, SHEET_DISMISS_FRACTION } from './gesture.ts'

export type Release = 'dismiss' | 'spring'

/** The sheet follows the finger down and never moves above its resting place. */
export const dragOffset = (dy: number): number => Math.max(dy, 0)

/** Past the threshold or flicked down: dismiss. Anything less springs back. */
export const releaseOutcome = (input: {
  dy: number
  height: number
  velocity: number
}): Release => {
  const { dy, height, velocity } = input
  if (dy <= 0 || height <= 0) return 'spring'
  if (dy >= height * SHEET_DISMISS_FRACTION) return 'dismiss'
  if (velocity >= FLICK_VELOCITY) return 'dismiss'
  return 'spring'
}

export interface ScrollRegion {
  /** The region can scroll vertically (its content is taller than it is and it allows scrolling). */
  scrollable: boolean
  scrollTop: number
}

/** A drag may start unless it begins inside a region that is scrolled away from its top. */
export const canStartDrag = (regions: ScrollRegion[]): boolean =>
  regions.every((r) => !r.scrollable || r.scrollTop <= 0)

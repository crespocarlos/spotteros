// What the two drag gestures share (swiping an exercise row, dragging a sheet down). Every
// position and distance here is measured along the drag axis: horizontal for a row (clientX),
// vertical for a sheet (clientY). The rules built on them are in `swipeRow.ts` and `swipeDismiss.ts`.

import { logger } from '../logger.ts'

/**
 * The finger must have moved this far along the axis, and clearly more along it than across it,
 * before the gesture takes the pointer (pointer capture). A tap on a button inside drifts a few
 * pixels, and capturing earlier would swallow its click.
 */
export const DRAG_SLOP_PX = 8
/** From this far along the axis the element already follows the finger, still without capture. */
export const DRAG_START_PX = 4
/** A row is committed when it was dragged this share of its own width. */
export const ROW_COMMIT_FRACTION = 0.35
/** A sheet is dismissed when it was dragged this share of its own height. */
export const SHEET_DISMISS_FRACTION = 0.35
/** Or when it was let go this fast (pixels per millisecond) along the axis. */
export const FLICK_VELOCITY = 0.5
/** Pointer positions older than this do not count toward the release speed. */
const VELOCITY_WINDOW_MS = 100

export interface Sample {
  /** Position along the drag axis (clientY for a sheet, clientX for a row). */
  pos: number
  t: number
}

/** Speed over the last moments of the drag, signed along the axis; 0 with too little data. */
export const releaseVelocity = (samples: Sample[]): number => {
  const last = samples[samples.length - 1]
  if (!last) return 0
  const first = samples.find((s) => last.t - s.t <= VELOCITY_WINDOW_MS)
  if (!first || last.t === first.t) return 0
  return (last.pos - first.pos) / (last.t - first.t)
}

/** Take the pointer once the gesture is clearly a drag; a pointer that is already gone cannot be captured. */
export const capturePointer = (
  el: { setPointerCapture?: (id: number) => void },
  id: number,
): void => {
  try {
    el.setPointerCapture?.(id)
  } catch (error) {
    logger.warn('pointer', error)
  }
}

/** Give the pointer back; already released is fine. */
export const releasePointer = (
  el: { releasePointerCapture?: (id: number) => void },
  id: number,
): void => {
  try {
    el.releasePointerCapture?.(id)
  } catch (error) {
    logger.warn('pointer', error)
  }
}

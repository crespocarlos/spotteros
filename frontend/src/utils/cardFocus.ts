// PROTOTYPE (variant B, focus mode): which exercise of the running workout is expanded. Pure.

/** `pinned` value meaning the person closed the open exercise: nothing is expanded. */
export const FOCUS_CLOSED = -1

/** The next exercise still to do after `from`, wrapping round to the start; FOCUS_CLOSED when all are done. */
export const nextOpen = (checked: readonly boolean[], from: number): number => {
  const n = checked.length
  for (let step = 1; step <= n; step += 1) {
    const i = (from + step) % n
    if (!checked[i]) return i
  }
  return FOCUS_CLOSED
}

/** The expanded exercise: the one the person chose (`pinned`), else the first not done, else none. */
export const focusIndex = (checked: readonly boolean[], pinned: number | null): number => {
  if (pinned !== null) return pinned
  const first = checked.findIndex((c) => !c)
  return first < 0 ? FOCUS_CLOSED : first
}

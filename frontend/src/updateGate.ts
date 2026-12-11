// When a new version of the app takes over. A deploy's service worker installs in the background and
// waits (`registerType: 'prompt'` in vite.config.ts); main.tsx hands its "take over and reload" step
// to this gate, which runs it only once no workout is running and the page is off screen, so nobody
// is reloaded in the middle of a set, and the effort prompt or an open sheet is never cut short.
// Closing the app fully lets the waiting worker take over on its own at the next start.
// In the entry, so it stays a few lines with no import (and no DOM: main.tsx reports the page's visibility).

/** What the workout hook knows: `unknown` until it has looked for a stored workout. */
export type WorkoutState = 'unknown' | 'active' | 'idle'

/** Whether a waiting new version may take over now: never during a workout or before the app knows, only off screen. */
const mayApplyUpdate = (workout: WorkoutState, hidden: boolean): boolean =>
  workout === 'idle' && hidden

interface UpdateGate {
  /** The workout hook reports whether a workout is running. */
  setWorkout: (state: WorkoutState) => void
  /** main.tsx reports whether the page is off screen. */
  setHidden: (hidden: boolean) => void
  /** A new version is installed and waiting; `apply` makes it take over and reloads the page. */
  waiting: (apply: () => void) => void
}

export const createUpdateGate = (): UpdateGate => {
  let workout: WorkoutState = 'unknown'
  let hidden = false
  let apply: (() => void) | null = null
  const check = (): void => {
    if (!apply || !mayApplyUpdate(workout, hidden)) return
    const run = apply
    apply = null
    run()
  }
  return {
    setWorkout: (state) => {
      workout = state
      check()
    },
    setHidden: (value) => {
      hidden = value
      check()
    },
    waiting: (fn) => {
      apply = fn
      check()
    },
  }
}

export const updateGate = createUpdateGate()

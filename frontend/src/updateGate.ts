// When a new version of the app takes over. A deploy's service worker installs in the background and
// waits (`registerType: 'prompt'` in vite.config.ts). main.tsx hands this gate two steps: "take over"
// (the waiting worker activates) and then "reload" (once the new worker controls the page, also in a
// second open page that did not ask for it). The gate runs a step only when nothing can be lost:
// - the app has said no workout is running (`useActiveWorkout` on the plan; App.tsx on a screen with
//   no form to fill); `unknown` until then, and on the sign-in steps, the onboarding form and the
//   invite screen, so a code being read in the mail app or a half-filled form is never reloaded away;
// - no sheet is open (sheets.ts reports it), so the effort prompt after Done is never cut short;
// - the page is off screen (main.tsx reports it), so nobody watches it reload.
// Checks wait for a microtask, so a step that ends a workout and opens a sheet in the same turn is seen
// as one change. A reload the person asked for (Reload after a chunk failed to load) runs the waiting
// step at once (`applyWaiting`); the step is told it was forced, so the take-over can force its own
// reload, and nothing stays forced after it. Closing the app fully lets the waiting worker take over
// on its own at the next start. In the entry, so it stays small: no import and no DOM.

/** What the app knows about a workout: `unknown` until it has looked, or while a form or sign-in is on screen. */
export type WorkoutState = 'unknown' | 'active' | 'idle'

/** A step of the update; `forced` is true when the person asked for it, so its follow-up step is forced too. */
type Step = (forced: boolean) => void

interface UpdateGate {
  /** The workout hook, or App.tsx off the plan, reports whether a reload could lose anything. */
  setWorkout: (state: WorkoutState) => void
  /** sheets.ts reports whether a sheet is open. */
  setSheetOpen: (open: boolean) => void
  /** main.tsx reports whether the page is off screen. */
  setHidden: (hidden: boolean) => void
  /** A step is waiting (the latest replaces the earlier); `forced` runs it now, past the conditions. */
  waiting: (step: Step, forced?: boolean) => void
  /** The person asked for a reload: run the waiting step now, forced. False when nothing waits. */
  applyWaiting: () => boolean
  /** A workout is running or a sheet is open: an automatic reload would lose what is on screen. */
  busy: () => boolean
}

export const createUpdateGate = (): UpdateGate => {
  let workout: WorkoutState = 'unknown'
  let sheetOpen = false
  let hidden = false
  let step: Step | null = null
  let queued = false
  const run = (forced: boolean): void => {
    if (!step) return
    const next = step
    step = null
    next(forced)
  }
  const check = (): void => {
    if (queued) return
    queued = true
    queueMicrotask(() => {
      queued = false
      if (workout === 'idle' && !sheetOpen && hidden) run(false)
    })
  }
  return {
    setWorkout: (state) => {
      workout = state
      check()
    },
    setSheetOpen: (open) => {
      sheetOpen = open
      check()
    },
    setHidden: (value) => {
      hidden = value
      check()
    },
    waiting: (next, forced = false) => {
      step = next
      if (forced) run(true)
      else check()
    },
    applyWaiting: () => {
      if (!step) return false
      run(true)
      return true
    },
    busy: () => workout === 'active' || sheetOpen,
  }
}

export const updateGate = createUpdateGate()

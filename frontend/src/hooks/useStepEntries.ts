import { useEffect, useRef } from 'preact/hooks'
import { onPopped, pushEntry, releaseEntry } from '../nav'

/**
 * A stepper owns one history entry for every step after the first, so the system Back goes from
 * step n to step n - 1 instead of leaving the form (the first step's entry is the page's own, see
 * `usePageEntry`). The step in state is the truth: when it rises an entry is pushed, when it falls
 * (the Back button, a server error that sends the person to an earlier step) the entries above it
 * are released, and when Back removes one, `onBack(step)` moves the step. Every entry is released
 * when the stepper goes, so nothing is left behind after saving or cancelling.
 */
export const useStepEntries = (
  active: boolean,
  step: number,
  onBack: (step: number) => void,
): void => {
  const back = useRef(onBack)
  back.current = onBack
  // tokens[i] is the entry of step i + 1; offs[i] stops listening to it.
  const tokens = useRef<number[]>([])
  const offs = useRef<(() => void)[]>([])

  const drop = (keep: number): void => {
    for (const off of offs.current.splice(keep)) off()
    tokens.current.splice(keep)
  }

  useEffect(() => {
    if (!active) return
    while (tokens.current.length < step) {
      const index = tokens.current.length
      const token = pushEntry({ onboardingStep: true })
      tokens.current.push(token)
      offs.current.push(
        onPopped(token, () => {
          // Back already removed this entry and any above it.
          drop(index)
          back.current(index)
        }),
      )
    }
    const extra = tokens.current[step]
    if (extra !== undefined) {
      drop(step)
      releaseEntry(extra)
    }
  }, [active, step])

  useEffect(
    () => () => {
      const first = tokens.current[0]
      drop(0)
      if (first !== undefined) releaseEntry(first)
    },
    [],
  )
}

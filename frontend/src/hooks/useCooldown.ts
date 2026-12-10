import { useCallback, useEffect, useState } from 'preact/hooks'

/** A countdown in whole seconds: `start()` begins it, `remaining` is 0 when it is over. */
export const useCooldown = (seconds: number): { remaining: number; start: () => void } => {
  const [remaining, setRemaining] = useState(0)
  useEffect(() => {
    if (remaining <= 0) return
    const timer = setTimeout(() => setRemaining((r) => r - 1), 1000)
    return () => clearTimeout(timer)
  }, [remaining])
  const start = useCallback(() => setRemaining(seconds), [seconds])
  return { remaining, start }
}

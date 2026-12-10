import { useCallback, useEffect, useRef } from 'preact/hooks'
import { onPopped, pushEntry, releaseEntry } from '../nav'

/**
 * A full page (Preferences, Privacy) owns one history entry while it is open, like a sheet does, so
 * the page's Back button and the system Back do the same thing: both end up in `onExit`. The
 * button calls the returned `goBack`; the system Back is published by `nav` (`onPopped`).
 * `onExit` must close the page, which releases the entry (it is not popped twice).
 */
export const usePageEntry = (active: boolean, onExit: () => void): (() => void) => {
  const exit = useRef(onExit)
  exit.current = onExit
  const token = useRef<number | null>(null)

  useEffect(() => {
    if (!active) return
    const mine = pushEntry({ page: true })
    token.current = mine
    const off = onPopped(mine, () => {
      // Back already removed the entry.
      token.current = null
      exit.current()
    })
    return () => {
      off()
      if (token.current === mine) releaseEntry(mine)
      token.current = null
    }
  }, [active])

  return useCallback(() => exit.current(), [])
}

import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { type DataFailure, data } from '../data'
import type { SetRow } from '../types'

export type SetHistory =
  | { status: 'loading' }
  | { status: 'error'; retry: () => void }
  | { status: 'ready'; sets: SetRow[] }

/**
 * Every set the person logged, read once when the Progress tab opens (the charts need all of them).
 * A failure goes through `onFailure` like every other read (a signed-out token ends the session) and
 * the tab shows a retry.
 */
export const useSetHistory = (onFailure: (failure: DataFailure) => boolean): SetHistory => {
  const [state, setState] = useState<{ status: 'loading' | 'error' | 'ready'; sets: SetRow[] }>({
    status: 'loading',
    sets: [],
  })
  const [attempt, setAttempt] = useState(0)
  const failureRef = useRef(onFailure)
  failureRef.current = onFailure
  const retry = useCallback(() => {
    setState({ status: 'loading', sets: [] })
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    let live = true
    void data.loadAllSets().then((res) => {
      if (!live) return
      if (!res.ok) {
        failureRef.current(res.error)
        setState({ status: 'error', sets: [] })
        return
      }
      setState({ status: 'ready', sets: res.data })
    })
    return () => {
      live = false
    }
  }, [attempt])

  if (state.status === 'ready') return { status: 'ready', sets: state.sets }
  return state.status === 'error' ? { status: 'error', retry } : { status: 'loading' }
}

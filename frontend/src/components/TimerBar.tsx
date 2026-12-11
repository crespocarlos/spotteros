import type { JSX } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import * as workout from '../i18n/en/workout'

interface TimerBarProps {
  startedAt: number
}

const formatElapsed = (elapsed: number): string => {
  const secs = elapsed % 60
  const mins = Math.floor(elapsed / 60) % 60
  const hrs = Math.floor(elapsed / 3600)
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`
}

const formatCompact = (elapsed: number): string => {
  const mins = Math.floor(elapsed / 60)
  const secs = elapsed % 60
  return `${mins}:${String(secs).padStart(2, '0')}`
}

export const TimerBar = ({ startedAt }: TimerBarProps): JSX.Element => {
  const [elapsed, setElapsed] = useState(0)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    const update = (): void => setElapsed(Math.floor((Date.now() - startedAt) / 1000))
    update()

    const id = setInterval(update, 1000)

    const onVisibility = (): void => {
      if (document.visibilityState === 'visible') update()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [startedAt])

  return (
    <button
      type="button"
      onClick={() => setExpanded((e) => !e)}
      style={{ bottom: 'var(--bar-bottom)', viewTransitionName: 'timer-bar' }}
      class="fixed left-1/2 z-40 min-h-11 -translate-x-1/2 rounded-pill border-[1.5px] border-time/60 bg-surface-float px-4 text-sm tabular-nums text-text-primary shadow-floating transition-colors duration-(--duration-fast) ease-out"
    >
      {expanded ? formatElapsed(elapsed) : workout.timer(formatCompact(elapsed))}
    </button>
  )
}

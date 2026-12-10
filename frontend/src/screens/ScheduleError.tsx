import type { JSX } from 'preact'
import { StatusScreen } from '../ui/StatusScreen'

type ScheduleErrorKind = 'load_failed' | 'not_ready' | 'empty'

const COPY: Record<ScheduleErrorKind, { message: string; next: string; action: string }> = {
  load_failed: {
    message: "Couldn't load your block.",
    next: 'Check your connection, then tap Retry.',
    action: 'Retry',
  },
  not_ready: {
    message: "Your block isn't ready yet. Check back in a few minutes.",
    next: 'New blocks are built once a day, in the morning (UTC). Tap Check again later.',
    action: 'Check again',
  },
  empty: {
    message: 'Your current block has no workouts.',
    next: 'Tap Reload. If it is still empty, email us.',
    action: 'Reload',
  },
}

interface Props {
  kind: ScheduleErrorKind
  onRetry: () => void
}

export const ScheduleError = ({ kind, onRetry }: Props): JSX.Element => {
  const { message, next, action } = COPY[kind]
  return (
    <StatusScreen
      title={message}
      action={{ label: action, onClick: onRetry }}
      support="Block problem"
    >
      <p class="text-sm">{next}</p>
    </StatusScreen>
  )
}

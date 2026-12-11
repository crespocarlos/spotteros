import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { StatusScreen } from '../ui/StatusScreen'

type ScheduleErrorKind = 'load_failed' | 'not_ready' | 'empty' | 'too_new'

const COPY: Record<ScheduleErrorKind, { message: string; next: string; action: string }> = {
  load_failed: { message: app.loadFailedMessage, next: app.loadFailedNext, action: app.retry },
  not_ready: { message: app.notReadyMessage, next: app.notReadyNext, action: app.checkAgain },
  empty: { message: app.emptyBlockMessage, next: app.emptyBlockNext, action: app.reload },
  // The saved block has a newer `schema_version` than this app reads.
  too_new: { message: app.tooNewMessage, next: app.tooNewNext, action: app.reload },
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
      support={app.scheduleErrorSubject}
    >
      <p class="text-sm">{next}</p>
    </StatusScreen>
  )
}

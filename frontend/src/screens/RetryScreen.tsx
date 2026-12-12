import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { StatusScreen } from '../ui/StatusScreen'

type ScheduleErrorKind = 'load_failed' | 'not_ready' | 'empty' | 'too_new'
type RetryKind = 'connection' | 'auth' | 'preferences' | ScheduleErrorKind

/** The screens with one line of explanation and one button that tries again. */
const RETRY: Record<RetryKind, { title: string; body: string; action: string; subject: string }> = {
  connection: {
    title: app.connectionErrorTitle,
    body: app.connectionErrorBody,
    action: app.retry,
    subject: app.connectionErrorSubject,
  },
  auth: {
    title: app.authUnavailableTitle,
    body: app.authUnavailableBody,
    action: app.retry,
    subject: app.authUnavailableSubject,
  },
  preferences: {
    title: app.preferencesErrorTitle,
    body: app.preferencesErrorBody,
    action: app.retry,
    subject: app.preferencesErrorSubject,
  },
  load_failed: {
    title: app.loadFailedMessage,
    body: app.loadFailedNext,
    action: app.retry,
    subject: app.scheduleErrorSubject,
  },
  not_ready: {
    title: app.notReadyMessage,
    body: app.notReadyNext,
    action: app.checkAgain,
    subject: app.scheduleErrorSubject,
  },
  empty: {
    title: app.emptyBlockMessage,
    body: app.emptyBlockNext,
    action: app.reload,
    subject: app.scheduleErrorSubject,
  },
  // The saved block has a newer `schema_version` than this app reads.
  too_new: {
    title: app.tooNewMessage,
    body: app.tooNewNext,
    action: app.reload,
    subject: app.scheduleErrorSubject,
  },
}

const drawRetry = (kind: RetryKind, onRetry: () => void): JSX.Element => {
  const { title, body, action, subject } = RETRY[kind]
  return (
    <StatusScreen title={title} action={{ label: action, onClick: onRetry }} support={subject}>
      <p class="text-sm">{body}</p>
    </StatusScreen>
  )
}

interface RetryProps {
  onRetry: () => void
}

export const ConnectionError = ({ onRetry }: RetryProps): JSX.Element =>
  drawRetry('connection', onRetry)
export const AuthUnavailable = ({ onRetry }: RetryProps): JSX.Element => drawRetry('auth', onRetry)
export const PreferencesError = ({ onRetry }: RetryProps): JSX.Element =>
  drawRetry('preferences', onRetry)
export const ScheduleError = ({
  kind,
  onRetry,
}: RetryProps & { kind: ScheduleErrorKind }): JSX.Element => drawRetry(kind, onRetry)

import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { StatusScreen } from '../ui/StatusScreen'

export const ConnectionError = ({ onRetry }: { onRetry: () => void }): JSX.Element => (
  <StatusScreen
    title={app.connectionErrorTitle}
    action={{ label: app.retry, onClick: onRetry }}
    support={app.connectionErrorSubject}
  >
    <p class="text-sm">{app.connectionErrorBody}</p>
  </StatusScreen>
)

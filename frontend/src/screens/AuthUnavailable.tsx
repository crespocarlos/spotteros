import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { StatusScreen } from '../ui/StatusScreen'

export const AuthUnavailable = ({ onRetry }: { onRetry: () => void }): JSX.Element => (
  <StatusScreen
    title={app.authUnavailableTitle}
    action={{ label: app.retry, onClick: onRetry }}
    support={app.authUnavailableSubject}
  >
    <p class="text-sm">{app.authUnavailableBody}</p>
  </StatusScreen>
)

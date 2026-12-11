import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { StatusScreen } from '../ui/StatusScreen'

export const PreferencesError = ({ onRetry }: { onRetry: () => void }): JSX.Element => (
  <StatusScreen
    title={app.preferencesErrorTitle}
    action={{ label: app.retry, onClick: onRetry }}
    support={app.preferencesErrorSubject}
  >
    <p class="text-sm">{app.preferencesErrorBody}</p>
  </StatusScreen>
)

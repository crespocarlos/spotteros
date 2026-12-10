import type { JSX } from 'preact'
import { StatusScreen } from '../ui/StatusScreen'

export const PreferencesError = ({ onRetry }: { onRetry: () => void }): JSX.Element => (
  <StatusScreen
    title="Your preferences did not load."
    action={{ label: 'Retry', onClick: onRetry }}
    support="Preferences did not load"
  >
    <p class="text-sm">Couldn't load your preferences.</p>
  </StatusScreen>
)

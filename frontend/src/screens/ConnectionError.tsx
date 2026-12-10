import type { JSX } from 'preact'
import { StatusScreen } from '../ui/StatusScreen'

export const ConnectionError = ({ onRetry }: { onRetry: () => void }): JSX.Element => (
  <StatusScreen
    title="Can't reach the server."
    action={{ label: 'Retry', onClick: onRetry }}
    support="Connection problem"
  >
    <p class="text-sm">Couldn't connect — check your connection and try again.</p>
  </StatusScreen>
)

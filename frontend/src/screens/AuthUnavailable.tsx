import type { JSX } from 'preact'
import { StatusScreen } from '../ui/StatusScreen'

export const AuthUnavailable = ({ onRetry }: { onRetry: () => void }): JSX.Element => (
  <StatusScreen
    title="Sign-in is unavailable."
    action={{ label: 'Retry', onClick: onRetry }}
    support="Sign-in trouble"
  >
    <p class="text-sm">
      Sign-in is having trouble right now. You are still signed in — try again in a moment.
    </p>
  </StatusScreen>
)

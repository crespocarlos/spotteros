import type { JSX } from 'preact'
import { HOLDING_USUAL_WAIT } from '../constants/copy'
import { useBackoffPoll } from '../hooks/useBackoffPoll'
import type { EnrollmentState } from '../types'
import { StatusScreen } from '../ui/StatusScreen'

interface Props {
  sub: EnrollmentState['holdingSubState']
  /** The last check could not reach the server: the screen stays and says so. */
  unreachable?: boolean
  /** The person tapped Check again. */
  onCheckAgain: () => void
  /** The timer's own check; a failure of it is only a notice. */
  onPoll?: () => void
  onEditAnswers: () => void
  onLogout: () => void
}

/** The profile is saved and the first block is not ready (or generation went wrong). */
export const PreferencesHolding = ({
  sub,
  unreachable = false,
  onCheckAgain,
  onPoll = onCheckAgain,
  onEditAnswers,
  onLogout,
}: Props): JSX.Element => {
  const isError = sub === 'error' || sub === 'escalated_timeout'
  // Ask again by itself while there is something to wait for.
  useBackoffPoll(onPoll, !isError)
  const msg =
    sub === 'post_generation'
      ? "We're building your first block."
      : sub === 'waiting'
        ? 'Your answers are saved and your first block is being prepared.'
        : sub === 'escalated_timeout'
          ? 'Your block is taking longer than expected.'
          : 'There was a problem building your block.'
  return (
    <StatusScreen
      title={msg}
      action={{ label: 'Check again', onClick: onCheckAgain }}
      secondary={[
        { label: 'Edit my answers', onClick: onEditAnswers },
        { label: 'Sign out', onClick: onLogout },
      ]}
      support="First block"
    >
      <p class="text-sm">{isError ? 'Email us and we will sort it out.' : HOLDING_USUAL_WAIT}</p>
      <p role="status" class="text-sm text-warning-soft">
        {unreachable ? "Can't reach the server, trying again." : ''}
      </p>
      {!isError && (
        <p class="text-sm">This page checks by itself. You can close the app and come back.</p>
      )}
    </StatusScreen>
  )
}

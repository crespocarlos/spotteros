import type { JSX } from 'preact'
import { useBackoffPoll } from '../hooks/useBackoffPoll'
import * as app from '../i18n/en/app'
import * as common from '../i18n/en/common'
import type { EnrollmentState } from '../types'
import { StatusScreen } from '../ui/StatusScreen'

export interface PreferencesHoldingProps {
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
}: PreferencesHoldingProps): JSX.Element => {
  const isError = sub === 'error' || sub === 'escalated_timeout'
  // Ask again by itself while there is something to wait for.
  useBackoffPoll(onPoll, !isError)
  const msg =
    sub === 'post_generation'
      ? app.holdingPostGeneration
      : sub === 'waiting'
        ? app.holdingWaiting
        : sub === 'escalated_timeout'
          ? app.holdingEscalatedTimeout
          : app.holdingError
  return (
    <StatusScreen
      title={msg}
      action={{ label: app.checkAgain, onClick: onCheckAgain }}
      secondary={[
        { label: app.editAnswers, onClick: onEditAnswers },
        { label: app.signOut, onClick: onLogout },
      ]}
      support={app.holdingSubject}
    >
      <p class="text-sm">{isError ? app.holdingEmailUs : common.holdingUsualWait}</p>
      <p role="status" class="text-sm text-warning-soft">
        {unreachable ? app.holdingUnreachable : ''}
      </p>
      {!isError && <p class="text-sm">{app.holdingChecksItself}</p>}
    </StatusScreen>
  )
}

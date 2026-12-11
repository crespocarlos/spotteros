import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import type { DataFailure } from '../data'
import * as app from '../i18n/en/app'
import { lazyComponent } from '../utils/lazyComponent'
import { savedInviteCode } from '../utils/storage'
import { Blocked } from './Blocked'

// Used once per friend: its own chunk, loaded when "Have an invite code?" is pressed.
const InviteRedeem = lazyComponent(
  () => import('../components/InviteRedeem').then((m) => m.InviteRedeem),
  () => <p class="text-sm text-text-muted">{app.loading}</p>,
)

export interface NotEnrolledProps {
  email?: string | undefined
  onLogout: () => void
  /** An invite code was accepted: ask again who the person is. */
  onJoined: () => void
  onFailure: (failure: DataFailure) => void
}

export const NotEnrolled = ({
  email,
  onLogout,
  onJoined,
  onFailure,
}: NotEnrolledProps): JSX.Element => {
  // A code typed on the sign-in screen opens the form at once, filled in.
  const [asking, setAsking] = useState(() => savedInviteCode() !== null)
  return (
    <Blocked
      message={app.notEnrolledMessage}
      next={app.notEnrolledNext}
      subject={app.notEnrolledSubject}
      email={email}
      onLogout={onLogout}
      {...(asking
        ? { quietLogout: true }
        : { primary: { label: app.haveInviteCode, onClick: () => setAsking(true) } })}
      extra={asking ? <InviteRedeem onJoined={onJoined} onFailure={onFailure} /> : null}
    />
  )
}

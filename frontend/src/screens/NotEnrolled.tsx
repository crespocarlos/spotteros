import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { InviteRedeem } from '../components/InviteRedeem'
import type { DataFailure } from '../data'
import * as onboarding from '../i18n/en/onboarding'
import { savedInviteCode } from '../utils/storage'
import { Blocked } from './Blocked'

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
      message={onboarding.notEnrolledMessage}
      next={onboarding.notEnrolledNext}
      subject={onboarding.notEnrolledSubject}
      email={email}
      onLogout={onLogout}
      {...(asking
        ? { quietLogout: true }
        : { primary: { label: onboarding.haveInviteCode, onClick: () => setAsking(true) } })}
      extra={asking ? <InviteRedeem onJoined={onJoined} onFailure={onFailure} /> : null}
    />
  )
}

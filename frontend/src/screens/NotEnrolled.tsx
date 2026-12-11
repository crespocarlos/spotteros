import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { brand } from '../brand'
import type { DataFailure } from '../data'
import { lazyComponent } from '../utils/lazyComponent'
import { INVITE_CODE_KEY, readTabText } from '../utils/storage'
import { Blocked } from './Blocked'

// Used once per friend: its own chunk, loaded when "Have an invite code?" is pressed.
const InviteRedeem = lazyComponent(
  () => import('../components/InviteRedeem').then((m) => m.InviteRedeem),
  () => <p class="text-sm text-text-muted">Loading…</p>,
)

interface Props {
  email?: string | undefined
  onLogout: () => void
  /** An invite code was accepted: ask again who the person is. */
  onJoined: () => void
  onFailure: (failure: DataFailure) => void
}

export const NotEnrolled = ({ email, onLogout, onJoined, onFailure }: Props): JSX.Element => {
  // A code typed on the sign-in screen opens the form at once, filled in.
  const [asking, setAsking] = useState(() => readTabText(INVITE_CODE_KEY) !== null)
  return (
    <Blocked
      message={`This email address isn't on the list for ${brand.name}.`}
      next={`${brand.name} is invite-only. Have an invite code? Enter it below. If not, ask the person who invited you to add this address, or sign in with the address they invited.`}
      subject="Access request"
      email={email}
      onLogout={onLogout}
      {...(asking
        ? { quietLogout: true }
        : { primary: { label: 'Have an invite code?', onClick: () => setAsking(true) } })}
      extra={asking ? <InviteRedeem onJoined={onJoined} onFailure={onFailure} /> : null}
    />
  )
}

import type { JSX } from 'preact'
import { Blocked } from './Blocked'

interface Props {
  email?: string | undefined
  onLogout: () => void
}

export const EmailNotVerified = ({ email, onLogout }: Props): JSX.Element => (
  <Blocked
    message={'Your email address has not been confirmed yet.'}
    next={
      'Open the confirmation email we sent and follow its link, or sign out and sign in with an email code.'
    }
    subject="Email not confirmed"
    email={email}
    onLogout={onLogout}
  />
)

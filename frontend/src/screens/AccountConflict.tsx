import type { JSX } from 'preact'
import { googleSignInOn } from '../googleSignInOn'
import { Blocked } from './Blocked'

interface Props {
  email?: string | undefined
  onLogout: () => void
}

export const AccountConflict = ({ email, onLogout }: Props): JSX.Element => (
  <Blocked
    message={'This email is already linked to a different sign-in method.'}
    next={
      googleSignInOn()
        ? 'Sign out, then sign in the way you did the first time: with Google, or with an email code.'
        : 'Sign out, then sign in with an email code.'
    }
    subject="Sign-in conflict"
    email={email}
    onLogout={onLogout}
  />
)

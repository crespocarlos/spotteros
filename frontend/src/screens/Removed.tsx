import type { JSX } from 'preact'
import { Blocked } from './Blocked'

interface Props {
  email?: string | undefined
  onLogout: () => void
}

export const Removed = ({ email, onLogout }: Props): JSX.Element => (
  <Blocked
    message={'This account has been deactivated.'}
    next={'If you would like to come back, email us and we will take a look.'}
    subject="Account deactivated"
    email={email}
    onLogout={onLogout}
  />
)

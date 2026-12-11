import type { JSX } from 'preact'
import { googleSignInOn } from '../googleSignInOn'
import * as app from '../i18n/en/app'
import { Blocked } from './Blocked'

interface Props {
  email?: string | undefined
  onLogout: () => void
}

export const AccountConflict = ({ email, onLogout }: Props): JSX.Element => (
  <Blocked
    message={app.conflictMessage}
    next={googleSignInOn() ? app.conflictNextWithGoogle : app.conflictNext}
    subject={app.conflictSubject}
    email={email}
    onLogout={onLogout}
  />
)

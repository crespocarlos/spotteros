import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { Blocked } from './Blocked'

interface Props {
  email?: string | undefined
  onLogout: () => void
}

export const Removed = ({ email, onLogout }: Props): JSX.Element => (
  <Blocked
    message={app.removedMessage}
    next={app.removedNext}
    subject={app.removedSubject}
    email={email}
    onLogout={onLogout}
  />
)

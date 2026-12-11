import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { Blocked } from './Blocked'

interface Props {
  email?: string | undefined
  onLogout: () => void
}

export const EmailNotVerified = ({ email, onLogout }: Props): JSX.Element => (
  <Blocked
    message={app.notVerifiedMessage}
    next={app.notVerifiedNext}
    subject={app.notVerifiedSubject}
    email={email}
    onLogout={onLogout}
  />
)

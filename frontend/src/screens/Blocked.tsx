import type { ComponentChildren, JSX } from 'preact'
import { StatusScreen } from '../ui/StatusScreen'

interface Props {
  message: string
  /** The one thing to do next, in a sentence. */
  next: string
  /** The subject of the support email. */
  subject: string
  email?: string | undefined
  onLogout: () => void
  /** The main action instead of "Use a different account" (NotEnrolled: "Have an invite code?"). */
  primary?: { label: string; onClick: () => void }
  /** "Use a different account" is drawn quiet: something else on the screen is the main action. */
  quietLogout?: boolean
  /** More below the next step (the invite form). */
  extra?: ComponentChildren
}

/** The person is signed in but may not use the app: say why, what to do, and offer another account. */
export const Blocked = ({
  message,
  next,
  subject,
  email,
  onLogout,
  primary,
  quietLogout = false,
  extra,
}: Props): JSX.Element => {
  const logout = { label: 'Use a different account', onClick: onLogout }
  return (
    <StatusScreen
      title={message}
      {...(primary
        ? { action: primary, secondary: [logout] }
        : quietLogout
          ? { secondary: [logout] }
          : { action: logout })}
      support={subject}
    >
      {email && <p class="text-sm text-text-muted">Signed in as {email}</p>}
      <p class="text-sm">{next}</p>
      {extra}
    </StatusScreen>
  )
}

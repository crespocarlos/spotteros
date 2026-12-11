import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { signOut } from '../auth'
import * as app from '../i18n/en/app'
import * as session from '../i18n/en/session'
import { StatusScreen } from '../ui/StatusScreen'
import { reloadApp } from '../utils/reloadApp'
import { supportAddress } from '../utils/support'

/**
 * What the error boundary shows when the app itself broke: Reload, a second way out that clears this
 * device (behind a confirming tap, for a crash that comes back with the same stored data) and the
 * support contact. A lazy chunk (the entry only has the boundary); it asks nothing of the app's state,
 * which is what just failed.
 */
export const Crash = (): JSX.Element => {
  const address = supportAddress()
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)

  const startFresh = async (): Promise<void> => {
    setBusy(true)
    try {
      // The app's own sign-out: it ends the session and clears everything stored for the person (`clearUserData`).
      await signOut({ clearData: true })
    } catch {
      /* a sign-out that fails still ends in a reload: the person asked for a fresh start */
    }
    location.reload()
  }

  return (
    <StatusScreen
      title={session.crashTitle}
      action={{ label: app.reload, onClick: reloadApp }}
      secondary={[
        confirming
          ? { label: session.confirmFresh, onClick: () => void startFresh(), loading: busy }
          : { label: session.startFresh, onClick: () => setConfirming(true) },
      ]}
      support={session.subject}
    >
      <p class="text-sm">{session.crashBody(address)}</p>
      {confirming && (
        <p class="text-sm" role="status">
          {session.freshWarning}
        </p>
      )}
    </StatusScreen>
  )
}

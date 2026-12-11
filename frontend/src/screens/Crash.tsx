import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { signOut } from '../auth'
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
      title="Something went wrong."
      action={{ label: 'Reload', onClick: reloadApp }}
      secondary={[
        confirming
          ? {
              label: 'Yes, sign out and clear this device',
              onClick: () => void startFresh(),
              loading: busy,
            }
          : { label: 'Sign out and start fresh', onClick: () => setConfirming(true) },
      ]}
      support="The app stopped working"
    >
      <p class="text-sm">
        Reload the app to carry on. Everything you already saved is safe.{' '}
        {address
          ? `If it keeps happening, write to ${address}.`
          : 'If it keeps happening, ask the person who invited you.'}
      </p>
      {confirming && (
        <p class="text-sm" role="status">
          This signs you out and removes what this device stored for you: a workout you had not
          saved yet is lost. Tap again to go ahead.
        </p>
      )}
    </StatusScreen>
  )
}

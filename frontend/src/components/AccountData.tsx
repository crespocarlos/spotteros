import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { accountApi } from '../accountApi'
import { brandSlug } from '../brand'
import { DELETION_RETENTION } from '../constants/copy'
import type { DataFailure } from '../data'
import { SHEET_TITLE_ID } from '../sheets'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { supportAddress } from '../utils/support'

export interface AccountDataProps {
  mode: 'export' | 'delete'
  /** Sign out and clear the device (reloads the app). */
  onSignOut: () => void
  onFailure: (failure: DataFailure) => void
  onClose: () => void
}

const CONFIRM_WORD = 'delete'

/** Offer the browser a file to save through a link: it cannot tell us whether the person kept it. */
const download = (json: string, name: string): void => {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  const link = window.document.createElement('a')
  link.href = url
  link.download = name
  window.document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

/**
 * Save the document. `shared`: the share sheet took the file (the call resolved). `cancelled`: the person
 * closed the share sheet. `asked`: a download was requested, which the browser does not confirm (an
 * installed app on iOS or Android may drop it), so the caller also shows the text to copy.
 */
const saveFile = async (json: string, name: string): Promise<'shared' | 'cancelled' | 'asked'> => {
  const file = new File([json], name, { type: 'application/json' })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled'
      // Any other refusal (for instance the tap was too long ago): fall back to the download.
    }
  }
  download(json, name)
  return 'asked'
}

/** "Export my data" and "Delete my account" (the content of the `account` sheet; a lazy chunk). */
export const AccountData = ({
  mode,
  onSignOut,
  onFailure,
  onClose,
}: AccountDataProps): JSX.Element => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [typed, setTyped] = useState('')
  const [signInKept, setSignInKept] = useState(false)
  const [copyText, setCopyText] = useState('')

  const runExport = async (): Promise<void> => {
    setError('')
    setDone('')
    setCopyText('')
    setBusy(true)
    const res = await accountApi.exportMyData()
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      setError('Could not export your data. Check your connection and try again.')
      return
    }
    const name = `${brandSlug}-data-${new Date().toISOString().slice(0, 10)}.json`
    const json = JSON.stringify(res.data, null, 2)
    const outcome = await saveFile(json, name)
    if (outcome === 'shared') setDone(`Saved as ${name}.`)
    else if (outcome === 'asked') {
      setDone(
        'Your browser was asked to save the file. If nothing happened, copy it from the box below.',
      )
      setCopyText(json)
    }
  }

  const runDelete = async (): Promise<void> => {
    if (typed.trim().toLowerCase() !== CONFIRM_WORD) {
      setError(`Type ${CONFIRM_WORD} to confirm.`)
      return
    }
    setError('')
    setBusy(true)
    const res = await accountApi.deleteMyAccount()
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      setError('Could not delete your account. Nothing may have changed: try again.')
      return
    }
    if (res.data.authDeleted) onSignOut()
    else setSignInKept(true)
  }

  if (mode === 'export') {
    return (
      <>
        <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
          Export my data
        </h2>
        <p class="mb-4 text-sm text-text-secondary">
          Saves one file with everything stored about you: your profile, plans, workouts, sets and
          the invite you used.
        </p>
        {error && (
          <p role="alert" class="mb-3 text-sm text-danger-soft">
            {error}
          </p>
        )}
        {done && (
          <p role="status" class="mb-3 text-sm text-text-secondary">
            {done}
          </p>
        )}
        {copyText && (
          <textarea
            readOnly
            aria-label="Your data as text"
            rows={6}
            value={copyText}
            onFocus={(e) => e.currentTarget.select()}
            class="mb-3 w-full rounded-control border border-border bg-surface-2 p-3 font-mono text-caption text-text-primary"
          />
        )}
        <div class="flex flex-col gap-2">
          <Button full loading={busy} onClick={() => void runExport()}>
            {busy ? 'Preparing…' : 'Download my data'}
          </Button>
          <Button full variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      </>
    )
  }

  if (signInKept) {
    const address = supportAddress()
    return (
      <>
        <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
          Your data is deleted
        </h2>
        <p class="mb-4 text-sm text-text-secondary">
          Your profile, plans and workouts are gone. Your sign-in account could not be removed
          automatically. {address ? `Email ${address}` : 'Ask the person who invited you'} and it
          will be removed: the owner can finish it from the dashboard. Signing out clears this
          device.
        </p>
        <Button full onClick={onSignOut}>
          Sign out
        </Button>
      </>
    )
  }

  return (
    <>
      <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
        Delete my account
      </h2>
      <p class="mb-4 text-sm text-text-secondary">
        This permanently deletes your profile, plans, workouts and sets, and your sign-in. It cannot
        be undone. Nothing about you stays in the app, and the invite you used is deleted too.
        Export your data first if you want a copy. {DELETION_RETENTION}
      </p>
      <form
        class="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void runDelete()
        }}
      >
        <Field id="delete-confirm" label={`Type ${CONFIRM_WORD} to confirm`} error={error}>
          {(control) => (
            <input
              {...control}
              type="text"
              value={typed}
              onInput={(e) => setTyped(e.currentTarget.value)}
              autocapitalize="off"
              autocorrect="off"
              autocomplete="off"
              spellcheck={false}
            />
          )}
        </Field>
        <Button type="submit" full variant="danger" loading={busy}>
          {busy ? 'Deleting…' : 'Delete my account and data'}
        </Button>
        <Button full variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </form>
    </>
  )
}

import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { accountApi } from '../accountApi'
import { brandSlug } from '../brand'
import { type DataFailure, data } from '../data'
import { DELETION_RETENTION } from '../operator'
import { type AccountMode, SHEET_TITLE_ID } from '../sheets'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { historyCsv } from '../utils/historyCsv'
import { lazyComponent } from '../utils/lazyComponent'
import { supportAddress } from '../utils/support'
import type { ImportHistoryProps } from './ImportHistory'

export interface AccountDataProps {
  mode: AccountMode
  /** Sign out and clear the device (reloads the app). */
  onSignOut: () => void
  onFailure: (failure: DataFailure) => void
  /** After an import added workouts: read the history again. */
  onImported: () => void
  onClose: () => void
}

/** The importer and its parser are a chunk of their own: few people ever import. */
const ImportHistory = lazyComponent<ImportHistoryProps>(
  () => import('./ImportHistory').then((m) => m.ImportHistory),
  () => <p class="text-sm text-text-muted">Loading…</p>,
)

const CONFIRM_WORD = 'delete'

type FileKind = 'json' | 'csv'
const MIME: Record<FileKind, string> = { json: 'application/json', csv: 'text/csv' }

/** Offer the browser a file to save through a link: it cannot tell us whether the person kept it. */
const download = (content: string, name: string, kind: FileKind): void => {
  const url = URL.createObjectURL(new Blob([content], { type: MIME[kind] }))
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
const saveFile = async (
  content: string,
  name: string,
  kind: FileKind,
): Promise<'shared' | 'cancelled' | 'asked'> => {
  const file = new File([content], name, { type: MIME[kind] })
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return 'shared'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return 'cancelled'
      // Any other refusal (for instance the tap was too long ago): fall back to the download.
    }
  }
  download(content, name, kind)
  return 'asked'
}

/** The workouts as CSV, one row per set, from the sessions and sets the person can read. */
const exportCsv = async (): Promise<
  { ok: true; csv: string } | { ok: false; error: DataFailure }
> => {
  const [sessions, sets] = await Promise.all([data.loadSessions(), data.loadAllSets()])
  if (!sessions.ok) return { ok: false, error: sessions.error }
  if (!sets.ok) return { ok: false, error: sets.error }
  return { ok: true, csv: historyCsv(sessions.data.sessions, sets.data) }
}

/** "Export my data", "Import workouts" and "Delete my account" (the content of the `account` sheet; a lazy chunk). */
export const AccountData = ({
  mode,
  onSignOut,
  onFailure,
  onImported,
  onClose,
}: AccountDataProps): JSX.Element => {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [typed, setTyped] = useState('')
  const [signInKept, setSignInKept] = useState(false)
  const [copyText, setCopyText] = useState('')

  const [busyKind, setBusyKind] = useState<FileKind | null>(null)

  const runExport = async (kind: FileKind): Promise<void> => {
    setError('')
    setDone('')
    setCopyText('')
    setBusy(true)
    setBusyKind(kind)
    let content = ''
    let failure: DataFailure | null = null
    if (kind === 'json') {
      const res = await accountApi.exportMyData()
      if (res.ok) content = JSON.stringify(res.data, null, 2)
      else failure = res.error
    } else {
      const res = await exportCsv()
      if (res.ok) content = res.csv
      else failure = res.error
    }
    setBusy(false)
    setBusyKind(null)
    if (failure) {
      onFailure(failure)
      setError('Could not export your data. Check your connection and try again.')
      return
    }
    const what = kind === 'json' ? 'data' : 'workouts'
    const name = `${brandSlug}-${what}-${new Date().toISOString().slice(0, 10)}.${kind}`
    const outcome = await saveFile(content, name, kind)
    if (outcome === 'shared') setDone(`Saved as ${name}.`)
    else if (outcome === 'asked') {
      setDone(
        'Your browser was asked to save the file. If nothing happened, copy it from the box below.',
      )
      setCopyText(content)
    }
  }

  if (mode === 'import') {
    return <ImportHistory onFailure={onFailure} onImported={onImported} onClose={onClose} />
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
          the invite you used. Your workouts also come as a spreadsheet (CSV): one row per set,
          weights in kilograms and pounds.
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
          <Button
            full
            loading={busyKind === 'json'}
            disabled={busy}
            onClick={() => void runExport('json')}
          >
            {busyKind === 'json' ? 'Preparing…' : 'Download my data'}
          </Button>
          <Button
            full
            variant="secondary"
            loading={busyKind === 'csv'}
            disabled={busy}
            onClick={() => void runExport('csv')}
          >
            {busyKind === 'csv' ? 'Preparing…' : 'Download workouts as CSV'}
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

import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { accountApi } from '../accountApi'
import { brandSlug } from '../brand'
import { type DataFailure, data } from '../data'
import * as account from '../i18n/en/account'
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
  () => <p class="text-sm text-text-muted">{account.loading}</p>,
)

const CONFIRM_WORD = account.confirmWord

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
      setError(account.exportFailed)
      return
    }
    const what = account.exportFileWord[kind]
    const name = `${brandSlug}-${what}-${new Date().toISOString().slice(0, 10)}.${kind}`
    const outcome = await saveFile(content, name, kind)
    if (outcome === 'shared') setDone(account.exportSaved(name))
    else if (outcome === 'asked') {
      setDone(account.exportAsked)
      setCopyText(content)
    }
  }

  if (mode === 'import') {
    return <ImportHistory onFailure={onFailure} onImported={onImported} onClose={onClose} />
  }

  const runDelete = async (): Promise<void> => {
    if (typed.trim().toLowerCase() !== CONFIRM_WORD) {
      setError(account.confirmError(CONFIRM_WORD))
      return
    }
    setError('')
    setBusy(true)
    const res = await accountApi.deleteMyAccount()
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      setError(account.deleteFailed)
      return
    }
    if (res.data.authDeleted) onSignOut()
    else setSignInKept(true)
  }

  if (mode === 'export') {
    return (
      <>
        <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
          {account.exportTitle}
        </h2>
        <p class="mb-4 text-sm text-text-secondary">{account.exportIntro}</p>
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
            aria-label={account.exportCopyLabel}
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
            {busyKind === 'json' ? account.preparing : account.downloadJson}
          </Button>
          <Button
            full
            variant="secondary"
            loading={busyKind === 'csv'}
            disabled={busy}
            onClick={() => void runExport('csv')}
          >
            {busyKind === 'csv' ? account.preparing : account.downloadCsv}
          </Button>
          <Button full variant="ghost" onClick={onClose}>
            {account.close}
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
          {account.signInKeptTitle}
        </h2>
        <p class="mb-4 text-sm text-text-secondary">
          {account.signInKeptBody(
            address ? account.emailContact(address) : account.accountAskInviter,
          )}
        </p>
        <Button full onClick={onSignOut}>
          {account.signOut}
        </Button>
      </>
    )
  }

  return (
    <>
      <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
        {account.deleteTitle}
      </h2>
      <p class="mb-4 text-sm text-text-secondary">{account.deleteBody(DELETION_RETENTION)}</p>
      <form
        class="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void runDelete()
        }}
      >
        <Field id="delete-confirm" label={account.confirmLabel(CONFIRM_WORD)} error={error}>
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
          {busy ? account.deleting : account.deleteSubmit}
        </Button>
        <Button full variant="ghost" onClick={onClose}>
          {account.cancel}
        </Button>
      </form>
    </>
  )
}

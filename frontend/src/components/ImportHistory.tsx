import type { JSX } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { type DataFailure, data } from '../data'
import { importSessions, removeImported } from '../importApi'
import { logger } from '../logger'
import { SHEET_TITLE_ID } from '../sheets'
import { dayZone } from '../stats/localDay'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Select } from '../ui/Select'
import { loadIds } from '../utils/exerciseKeys'
import { type ImportPreview, type ImportSource, parseImport } from '../utils/importCsv'
import { isWeightUnit, type WeightUnit } from '../utils/units'

export interface ImportHistoryProps {
  onFailure: (failure: DataFailure) => void
  /** Workouts were added: the app reads its history again. */
  onImported: () => void
  onClose: () => void
}

/** A file as read: its text, the name map, and the clock and zone it is parsed against (fixed when chosen). */
interface ChosenFile {
  text: string
  ids: Record<string, string>
  now: Date
  tz: string | undefined
}

const SOURCE_NAMES: Record<ImportSource, string> = { strong: 'Strong', hevy: 'Hevy' }
const MAX_FILE_BYTES = 5 * 1024 * 1024
const UNMATCHED_SHOWN = 5
const TOO_LARGE = 'This file is larger than 5 MB. Export a shorter date range and try again.'
const UNREADABLE = 'Could not read this file. Choose the CSV file again.'

const plural = (n: number, one: string, many = `${one}s`): string =>
  `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** What the file holds and what will be left out, in words. */
const Summary = ({ preview }: { preview: ImportPreview }): JSX.Element => {
  const { sessions, setCount, unmatched, warmups, otherSkipped } = preview
  const unmatchedSets = unmatched.reduce((n, u) => n + u.sets, 0)
  const names = unmatched.slice(0, UNMATCHED_SHOWN).map((u) => u.name || '(no name)')
  const more = unmatched.length - names.length
  return (
    <div role="status" class="flex flex-col gap-1 text-sm text-text-secondary">
      <p class="text-text-primary">
        {plural(sessions.length, 'workout')}, {plural(setCount, 'set')} to import.
      </p>
      {unmatched.length > 0 && (
        <p>
          {plural(unmatched.length, 'exercise')} not recognised, so their{' '}
          {plural(unmatchedSets, 'set')} will be left out: {names.join(', ')}
          {more > 0 ? ` and ${more} more` : ''}.
        </p>
      )}
      {warmups > 0 && <p>{plural(warmups, 'warm-up set')} left out.</p>}
      {otherSkipped > 0 && (
        <p>
          {plural(otherSkipped, 'row')} left out: no reps or time, a value out of range, or a date
          that could not be read.
        </p>
      )}
    </div>
  )
}

/** Undo an import: every workout imported from one app goes, with its sets, after a confirm. */
const RemoveImported = ({
  disabled,
  onFailure,
  onRemoved,
}: {
  disabled: boolean
  onFailure: (failure: DataFailure) => void
  onRemoved: () => void
}): JSX.Element => {
  const [asking, setAsking] = useState<ImportSource | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)

  const remove = async (source: ImportSource): Promise<void> => {
    setBusy(true)
    const res = await removeImported(data.rpc, source)
    setBusy(false)
    setAsking(null)
    if (!res.ok) {
      onFailure(res.error)
      setMessage({
        text: 'Could not remove the workouts. Check your connection and try again.',
        failed: true,
      })
      return
    }
    if (res.data > 0) onRemoved()
    setMessage({ text: `Removed ${plural(res.data, 'workout')}.`, failed: false })
  }

  if (asking) {
    return (
      <div class="flex flex-col gap-2">
        <p class="text-sm text-text-primary">
          Remove every workout imported from {SOURCE_NAMES[asking]}, with its sets? Workouts you
          logged in the app stay. You can import the file again afterwards.
        </p>
        <Button full variant="danger" loading={busy} onClick={() => void remove(asking)}>
          {busy ? 'Removing…' : `Remove workouts imported from ${SOURCE_NAMES[asking]}`}
        </Button>
        <Button full variant="ghost" disabled={busy} onClick={() => setAsking(null)}>
          Cancel
        </Button>
      </div>
    )
  }
  return (
    <div class="flex flex-col gap-2">
      {message && (
        <p
          role={message.failed ? 'alert' : 'status'}
          class={`text-sm ${message.failed ? 'text-danger-soft' : 'text-text-secondary'}`}
        >
          {message.text}
        </p>
      )}
      {(['strong', 'hevy'] as const).map((source) => (
        <Button
          key={source}
          full
          variant="secondary"
          disabled={disabled}
          onClick={() => {
            setMessage(null)
            setAsking(source)
          }}
        >
          Remove workouts imported from {SOURCE_NAMES[source]}
        </Button>
      ))}
    </div>
  )
}

/** Settings, "Import workouts": past workouts from a Strong or Hevy CSV export (a lazy chunk). */
export const ImportHistory = ({
  onFailure,
  onImported,
  onClose,
}: ImportHistoryProps): JSX.Element => {
  const [csv, setCsv] = useState<ChosenFile | null>(null)
  // No default: a file that does not record its unit waits for the person to say it (a wrong guess would store
  // every weight 2.2 times off).
  const [unit, setUnit] = useState<WeightUnit | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')

  // Parsed once per file and unit; Import sends exactly this preview.
  const parsed = useMemo(
    () =>
      csv
        ? parseImport(csv.text, { unit: unit ?? 'kg', ids: csv.ids, now: csv.now, tz: csv.tz })
        : null,
    [csv, unit],
  )
  const preview = parsed?.ok ? parsed.preview : null
  const fileError = parsed && !parsed.ok ? parsed.error : ''
  const unitMissing = preview !== null && preview.unitInFile === null && unit === null

  const choose = async (file: File | undefined): Promise<void> => {
    setCsv(null)
    setUnit(null)
    setError('')
    setDone('')
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      setError(TOO_LARGE)
      return
    }
    try {
      const [text, ids] = await Promise.all([file.text(), loadIds()])
      setCsv({ text, ids, now: new Date(), tz: dayZone() })
    } catch (e) {
      logger.warn('import-read', e)
      setError(UNREADABLE)
    }
  }

  const run = async (): Promise<void> => {
    if (!preview || unitMissing) return
    setError('')
    setBusy(true)
    const res = await importSessions(data.rpc, preview.source, preview.sessions)
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      const added = res.written.created
      if (added > 0) onImported()
      const addedNote = added > 0 ? ` ${plural(added, 'workout')} from this file were added.` : ''
      // A refusal says why in its own words; only a request that got no answer is worth trying again.
      setError(
        res.refused
          ? `${res.error.message ?? 'The import was refused.'}${addedNote}`
          : `Could not finish the import${
              added > 0 ? ` (${plural(added, 'workout')} added)` : ''
            }. Check your connection and import the same file again: workouts already added are not added twice.`,
      )
      return
    }
    const { created, existing } = res.data
    if (created > 0) onImported()
    setCsv(null)
    setDone(
      `Added ${plural(created, 'workout')}.${
        existing > 0
          ? ` ${plural(existing, 'workout')} from this file ${existing === 1 ? 'was' : 'were'} already there.`
          : ''
      }`,
    )
  }

  return (
    <>
      <h2 id={SHEET_TITLE_ID} class="mb-2 text-lg font-semibold text-text-primary">
        Import workouts
      </h2>
      <p class="mb-4 text-sm text-text-secondary">
        Add your past workouts from a Strong or Hevy export (a CSV file of at most 5 MB). They show
        in your history and progress, and your coach reads them. Exercises the app does not know are
        left out.
      </p>
      <div class="flex flex-col gap-3">
        <Field
          id="import-file"
          label="CSV file"
          error={error || fileError || undefined}
          errorRole="alert"
        >
          {(control) => (
            <input
              {...control}
              type="file"
              accept=".csv,text/csv"
              disabled={busy}
              onChange={(e) => {
                const input = e.currentTarget
                const file = input.files?.[0]
                // Cleared at once, so the same file can be chosen again (after a removal, or a fix to it).
                input.value = ''
                void choose(file)
              }}
            />
          )}
        </Field>
        {preview && preview.unitInFile === null && (
          <Field
            id="import-unit"
            label="Weights in this file are in"
            hint="This file does not record its unit: Strong writes weights in the unit the app was set to. Choose it before you import."
          >
            {(control) => (
              <Select
                {...control}
                value={unit ?? ''}
                disabled={busy}
                onChange={(e) => {
                  const next = e.currentTarget.value
                  if (isWeightUnit(next)) setUnit(next)
                }}
              >
                <option value="" disabled>
                  Choose a unit
                </option>
                <option value="kg">Kilograms (kg)</option>
                <option value="lb">Pounds (lb)</option>
              </Select>
            )}
          </Field>
        )}
        {preview && <Summary preview={preview} />}
        {done && (
          <p role="status" class="text-sm text-text-secondary">
            {done}
          </p>
        )}
        {preview && preview.sessions.length > 0 && (
          <Button full loading={busy} disabled={unitMissing} onClick={() => void run()}>
            {busy ? 'Importing…' : `Import ${plural(preview.sessions.length, 'workout')}`}
          </Button>
        )}
        <RemoveImported disabled={busy} onFailure={onFailure} onRemoved={onImported} />
        <Button full variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </>
  )
}

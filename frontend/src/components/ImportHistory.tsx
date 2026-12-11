import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { type DataFailure, data } from '../data'
import { useWeightUnit } from '../hooks/useWeightUnit'
import { importSessions } from '../importApi'
import { logger } from '../logger'
import { SHEET_TITLE_ID } from '../sheets'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { Select } from '../ui/Select'
import { loadIds } from '../utils/exerciseKeys'
import { type ImportPreview, parseImport } from '../utils/importCsv'
import { isWeightUnit, type WeightUnit } from '../utils/units'

export interface ImportHistoryProps {
  onFailure: (failure: DataFailure) => void
  /** Workouts were added: the app reads its history again. */
  onImported: () => void
  onClose: () => void
}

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

/** Settings, "Import workouts": past workouts from a Strong or Hevy CSV export (a lazy chunk). */
export const ImportHistory = ({
  onFailure,
  onImported,
  onClose,
}: ImportHistoryProps): JSX.Element => {
  const personUnit = useWeightUnit()
  const [csv, setCsv] = useState<{ text: string; ids: Record<string, string> } | null>(null)
  const [unit, setUnit] = useState<WeightUnit>(personUnit)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')

  const parsed = csv ? parseImport(csv.text, { unit, ids: csv.ids, now: new Date() }) : null
  const preview = parsed?.ok ? parsed.preview : null
  const fileError = parsed && !parsed.ok ? parsed.error : ''

  const choose = async (file: File | undefined): Promise<void> => {
    setCsv(null)
    setError('')
    setDone('')
    if (!file) return
    if (file.size > MAX_FILE_BYTES) {
      setError(TOO_LARGE)
      return
    }
    try {
      const [text, ids] = await Promise.all([file.text(), loadIds()])
      setCsv({ text, ids })
    } catch (e) {
      logger.warn('import-read', e)
      setError(UNREADABLE)
    }
  }

  const run = async (): Promise<void> => {
    if (!preview) return
    setError('')
    setBusy(true)
    const res = await importSessions(data.rpc, preview.source, preview.sessions)
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      const added = res.written?.created ?? 0
      if (added > 0) onImported()
      setError(
        `${res.error.kind === 'error' && res.error.message ? `${res.error.message} ` : ''}Could not finish the import${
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
              onChange={(e) => void choose(e.currentTarget.files?.[0])}
            />
          )}
        </Field>
        {preview && preview.unitInFile === null && (
          <Field
            id="import-unit"
            label="Weights in this file are in"
            hint="Strong exports weights in the unit the app was set to."
          >
            {(control) => (
              <Select
                {...control}
                value={unit}
                disabled={busy}
                onChange={(e) => {
                  const next = e.currentTarget.value
                  if (isWeightUnit(next)) setUnit(next)
                }}
              >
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
          <Button full loading={busy} onClick={() => void run()}>
            {busy ? 'Importing…' : `Import ${plural(preview.sessions.length, 'workout')}`}
          </Button>
        )}
        <Button full variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
    </>
  )
}

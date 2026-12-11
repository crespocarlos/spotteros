// Writes imported workouts with `import_sessions` (db/migrations/021_import_sessions.sql), in batches the
// function accepts. Part of the import chunk; it calls the database through `data.rpc`, so it shares the session
// refresh and the one error mapper of data.ts. Every failure comes back as a value.
import type { DataFailure, Result } from './data.ts'
import {
  IMPORT_BLOCK_TITLE,
  type ImportSession,
  type ImportSource,
  importClientId,
} from './utils/importCsv.ts'

type Rpc = <T>(name: string, args?: Record<string, unknown>) => Promise<Result<T | null>>

export interface ImportOutcome {
  created: number
  existing: number
}

/** `import_sessions` takes at most 100 sessions a call; a batch also stops near this many sets, to keep a request small. */
const MAX_SESSIONS_PER_CALL = 100
const MAX_SETS_PER_CALL = 3000

const MESSAGES: Record<string, string> = {
  too_many:
    'You have imported as many workouts as the app keeps (5,000). Nothing more can be added.',
}

/** A failed import: what was written before it, and whether the server refused (true) or never answered. */
type ImportFailure = { ok: false; error: DataFailure; written: ImportOutcome; refused: boolean }

const refusal = (code: string | undefined): DataFailure =>
  code === 'not_enrolled'
    ? { kind: 'not_enrolled' }
    : { kind: 'error', message: MESSAGES[code ?? ''] ?? String(code ?? 'unexpected answer') }

/** Sessions in order, cut into batches of at most 100 sessions and about 3000 sets. */
export const importBatches = (sessions: readonly ImportSession[]): ImportSession[][] => {
  const batches: ImportSession[][] = []
  let current: ImportSession[] = []
  let sets = 0
  for (const s of sessions) {
    if (
      current.length > 0 &&
      (current.length >= MAX_SESSIONS_PER_CALL || sets + s.sets.length > MAX_SETS_PER_CALL)
    ) {
      batches.push(current)
      current = []
      sets = 0
    }
    current.push(s)
    sets += s.sets.length
  }
  if (current.length > 0) batches.push(current)
  return batches
}

/**
 * Import every session, batch after batch. On a failure the batches already written stay written (a second import
 * of the file finds them and adds the rest); the failure carries what was written before it in `written`, and
 * `refused` when the server answered with a refusal (`too_many`, `not_enrolled`) rather than not answering.
 */
export const importSessions = async (
  rpc: Rpc,
  source: ImportSource,
  sessions: readonly ImportSession[],
): Promise<{ ok: true; data: ImportOutcome } | ImportFailure> => {
  const total: ImportOutcome = { created: 0, existing: 0 }
  for (const batch of importBatches(sessions)) {
    const payload = {
      source,
      sessions: await Promise.all(
        batch.map(async ({ sourceKey, ...s }) => ({
          ...s,
          client_id: await importClientId(source, sourceKey),
          workout: IMPORT_BLOCK_TITLE[source],
        })),
      ),
    }
    const res = await rpc<{ ok?: boolean; error?: string; created?: number; existing?: number }>(
      'import_sessions',
      { payload },
    )
    if (!res.ok) return { ok: false, error: res.error, written: { ...total }, refused: false }
    const body = res.data
    if (body?.ok !== true) {
      return { ok: false, error: refusal(body?.error), written: { ...total }, refused: true }
    }
    total.created += Number(body.created ?? 0)
    total.existing += Number(body.existing ?? 0)
  }
  return { ok: true, data: total }
}

/** Undo the imports from one source (`remove_imported_sessions`): how many workouts were removed. */
export const removeImported = async (rpc: Rpc, source: ImportSource): Promise<Result<number>> => {
  const res = await rpc<{ ok?: boolean; error?: string; removed?: number }>(
    'remove_imported_sessions',
    { source },
  )
  if (!res.ok) return res
  if (res.data?.ok !== true) return { ok: false, error: refusal(res.data?.error) }
  return { ok: true, data: Number(res.data.removed ?? 0) }
}

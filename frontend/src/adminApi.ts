// The in-app admin's calls (docs/admin.md). A lazy chunk: nothing here is needed to open the app. Every call
// goes through `data.rpc`, so it shares the session refresh and the one error mapper of data.ts, and every
// failure and every refusal of the database comes back as a value. The database does the checking (each
// `admin_*` function refuses anyone who is not an admin); this module only reads the answers.
import { data, type Result } from './data.ts'

type Rpc = typeof data.rpc

type PersonState = 'active' | 'invited' | 'removed'

export interface AdminPerson {
  /** The full `allowed_users.id`: what `removePerson` takes. */
  id: string
  /** What logs and alerts show. */
  shortId: string
  name: string
  state: PersonState
  isAdmin: boolean
  lastSessionAt: string | null
}

type InviteStatus = 'open' | 'used' | 'revoked' | 'expired'

export interface AdminInvite {
  id: number
  name: string
  status: InviteStatus
  expiresAt: string
}

export interface ErrorGroup {
  message: string
  occurrences: number
  people: number
  lastSeen: string
}

export interface AdminAction {
  id: number
  at: string
  admin: string
  action: string
  target: string | null
}

export interface CreatedInvite {
  id: number
  /** 32 hex characters, shown once: the database keeps only its hash. */
  code: string
  expiresAt: string
}

export interface RemoveAnswer {
  name: string
  shortId: string
  dryRun: boolean
}

const ok = <T>(value: T): Result<T> => ({ ok: true, data: value })
const fail = (message: string): Result<never> => ({ ok: false, error: { kind: 'error', message } })

/** What the database says when it refuses, in words for the screen. */
const REASONS: Record<string, string> = {
  invalid_name: 'The name must be 1 to 100 characters.',
  invalid_days: 'Days must be from 1 to 30.',
  rate_limited: 'Too many invites in the last hour. Try again later.',
  not_open: 'That invite is already used, revoked or expired.',
  unknown_person: 'That person is not on the list.',
  is_admin: 'An admin cannot be removed here. Take the admin flag away first (docs/admin.md).',
  already_removed: 'That person is already removed.',
}

type Row = Record<string, unknown>
const isRow = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : [])
const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const toPerson = (r: Row): AdminPerson => ({
  id: text(r.id),
  shortId: text(r.short_id),
  name: text(r.name),
  state: r.state === 'removed' ? 'removed' : r.state === 'invited' ? 'invited' : 'active',
  isAdmin: r.is_admin === true,
  lastSessionAt: typeof r.last_session_at === 'string' ? r.last_session_at : null,
})

const STATUSES: readonly string[] = ['open', 'used', 'revoked', 'expired']
const toInvite = (r: Row): AdminInvite => ({
  id: Number(r.id),
  name: text(r.name),
  status: STATUSES.includes(text(r.status)) ? (text(r.status) as InviteStatus) : 'expired',
  expiresAt: text(r.expires_at),
})

export const createAdminApi = (rpc: Rpc) => {
  /** Reads a list answer: the failure as it is, anything but an array as "unexpected answer". */
  const list = async <T>(
    name: string,
    args: Record<string, unknown> | undefined,
    map: (r: Row) => T,
  ): Promise<Result<T[]>> => {
    const res = await rpc<unknown>(name, args)
    if (!res.ok) return res
    if (!Array.isArray(res.data)) return fail('unexpected answer')
    return ok(rows(res.data).map(map))
  }

  /** Reads an `{ ok, ... }` answer: the refusal's words, or the object. */
  const answer = async (name: string, args: Record<string, unknown>): Promise<Result<Row>> => {
    const res = await rpc<unknown>(name, args)
    if (!res.ok) return res
    if (!isRow(res.data)) return fail('unexpected answer')
    if (res.data.ok !== true) return fail(REASONS[text(res.data.error)] ?? 'The database refused.')
    return ok(res.data)
  }

  /** Whether the signed-in person is an admin (false for everyone else, and when the answer is odd). */
  const isAdmin = async (): Promise<Result<boolean>> => {
    const res = await rpc<unknown>('is_admin')
    return res.ok ? ok(res.data === true) : res
  }

  const people = () => list('admin_people', undefined, toPerson)
  const invites = () => list('admin_invites', undefined, toInvite)
  const errors = (days = 7) =>
    list(
      'admin_errors',
      { days },
      (r): ErrorGroup => ({
        message: text(r.message),
        occurrences: Number(r.occurrences),
        people: Number(r.people),
        lastSeen: text(r.last_seen),
      }),
    )
  const activity = () =>
    list(
      'admin_activity',
      undefined,
      (r): AdminAction => ({
        id: Number(r.id),
        at: text(r.at),
        admin: text(r.admin),
        action: text(r.action),
        target: typeof r.target === 'string' ? r.target : null,
      }),
    )

  const createInvite = async (name: string, days: number): Promise<Result<CreatedInvite>> => {
    const res = await answer('admin_create_invite', { invitee: name, days })
    if (!res.ok) return res
    const { id, code, expires_at: expiresAt } = res.data
    if (typeof code !== 'string' || typeof expiresAt !== 'string') return fail('unexpected answer')
    return ok({ id: Number(id), code, expiresAt })
  }

  const revokeInvite = async (id: number): Promise<Result<null>> => {
    const res = await answer('admin_revoke_invite', { invite_id: id })
    return res.ok ? ok(null) : res
  }

  /** `dryRun` (the default) says who would be removed and changes nothing. */
  const removePerson = async (id: string, dryRun = true): Promise<Result<RemoveAnswer>> => {
    const res = await answer('admin_remove_person', { person: id, dry_run: dryRun })
    if (!res.ok) return res
    return ok({
      name: text(res.data.name),
      shortId: text(res.data.short_id),
      dryRun: res.data.dry_run !== false,
    })
  }

  return { isAdmin, people, invites, errors, activity, createInvite, revokeInvite, removePerson }
}

export type AdminApi = ReturnType<typeof createAdminApi>

export const adminApi: AdminApi = createAdminApi(data.rpc)

import type { JSX } from 'preact'
import { useCallback, useEffect, useState } from 'preact/hooks'
import {
  type AdminAction,
  type AdminApi,
  type AdminInvite,
  type AdminPerson,
  adminApi,
  type ErrorGroup,
} from '../adminApi'
import { usePageEntry } from '../hooks/usePageEntry'
import { PageHeader } from '../ui/PageHeader'
import { InvitesSection } from './admin/InvitesSection'
import { PeopleSection } from './admin/PeopleSection'
import { ReportsSection } from './admin/ReportsSection'

interface AdminData {
  people: AdminPerson[]
  invites: AdminInvite[]
  errors: ErrorGroup[]
  activity: AdminAction[]
}

type View =
  | { kind: 'loading' }
  | { kind: 'forbidden' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; data: AdminData }

interface AdminPageProps {
  onBack: () => void
  /** Where Back goes, in words (the tab Settings was opened from). */
  backTo?: string
  /** Tests pass a stub; the app uses the real calls. */
  api?: AdminApi
}

/** `#/admin`: people, invites and errors for whoever runs this deployment. The database refuses everyone else. */
export const AdminPage = ({ onBack, backTo, api = adminApi }: AdminPageProps): JSX.Element => {
  const goBack = usePageEntry(true, onBack)
  const [view, setView] = useState<View>({ kind: 'loading' })

  const load = useCallback(async (): Promise<void> => {
    const admin = await api.isAdmin()
    if (!admin.ok)
      return setView({
        kind: 'error',
        message: admin.error.message ?? 'Could not check your access.',
      })
    if (!admin.data) return setView({ kind: 'forbidden' })
    const [people, invites, errors, activity] = await Promise.all([
      api.people(),
      api.invites(),
      api.errors(7),
      api.activity(),
    ])
    if (!people.ok)
      return setView({ kind: 'error', message: people.error.message ?? 'Could not load people.' })
    if (!invites.ok)
      return setView({ kind: 'error', message: invites.error.message ?? 'Could not load invites.' })
    if (!errors.ok)
      return setView({ kind: 'error', message: errors.error.message ?? 'Could not load errors.' })
    if (!activity.ok)
      return setView({
        kind: 'error',
        message: activity.error.message ?? 'Could not load activity.',
      })
    setView({
      kind: 'ready',
      data: {
        people: people.data,
        invites: invites.data,
        errors: errors.data,
        activity: activity.data,
      },
    })
  }, [api])

  useEffect(() => {
    void load()
  }, [load])

  return (
    <>
      <PageHeader
        title="Admin"
        description="People, invites and errors for this deployment. Raw data is in Supabase Studio (docs/admin.md)."
        onBack={goBack}
        {...(backTo ? { backTo } : {})}
      />
      {view.kind === 'loading' && <p class="text-sm text-text-muted">Loading…</p>}
      {view.kind === 'forbidden' && (
        <p role="alert" class="text-sm text-text-secondary">
          This page is for the people who run this deployment. Your account is not one of them.
        </p>
      )}
      {view.kind === 'error' && (
        <div class="flex flex-col gap-3">
          <p role="alert" class="text-sm text-danger-soft">
            {view.message}
          </p>
          <button
            type="button"
            class="min-h-11 self-start text-sm font-semibold text-accent-hover underline"
            onClick={() => void load()}
          >
            Try again
          </button>
        </div>
      )}
      {view.kind === 'ready' && (
        <div class="flex flex-col gap-section-gap">
          <PeopleSection api={api} people={view.data.people} onChanged={() => void load()} />
          <InvitesSection api={api} invites={view.data.invites} onChanged={() => void load()} />
          <ReportsSection errors={view.data.errors} activity={view.data.activity} />
        </div>
      )}
    </>
  )
}

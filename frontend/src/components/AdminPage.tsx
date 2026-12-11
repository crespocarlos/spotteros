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
import * as account from '../i18n/en/account'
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
    const access = await api.isAdmin()
    if (!access.ok)
      return setView({ kind: 'error', message: access.error.message ?? account.failedAccess })
    if (!access.data) return setView({ kind: 'forbidden' })
    const [people, invites, errors, activity] = await Promise.all([
      api.people(),
      api.invites(),
      api.errors(7),
      api.activity(),
    ])
    if (!people.ok)
      return setView({ kind: 'error', message: people.error.message ?? account.failedPeople })
    if (!invites.ok)
      return setView({ kind: 'error', message: invites.error.message ?? account.failedInvites })
    if (!errors.ok)
      return setView({ kind: 'error', message: errors.error.message ?? account.failedErrors })
    if (!activity.ok)
      return setView({ kind: 'error', message: activity.error.message ?? account.failedActivity })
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
        title={account.adminTitle}
        description={account.description}
        onBack={goBack}
        {...(backTo ? { backTo } : {})}
      />
      {view.kind === 'loading' && <p class="text-sm text-text-muted">{account.loading}</p>}
      {view.kind === 'forbidden' && (
        <p role="alert" class="text-sm text-text-secondary">
          {account.forbidden}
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
            {account.tryAgain}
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

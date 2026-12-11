import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import type { AdminApi, AdminPerson, RemoveAnswer } from '../../adminApi'
import * as account from '../../i18n/en/account'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'

interface PeopleSectionProps {
  api: AdminApi
  people: AdminPerson[]
  onChanged: () => void
}

const STATE_WORDS: Record<AdminPerson['state'], string> = account.personStates

/** A removal waits for a second tap: the first one is a dry run that says who would lose access. */
export const PeopleSection = ({ api, people, onChanged }: PeopleSectionProps): JSX.Element => {
  const [asked, setAsked] = useState<{ id: string; answer: RemoveAnswer } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const ask = async (person: AdminPerson): Promise<void> => {
    setBusy(true)
    setError('')
    const res = await api.removePerson(person.id, true)
    setBusy(false)
    if (res.ok) setAsked({ id: person.id, answer: res.data })
    else setError(res.error.message ?? account.checkFailed)
  }
  const confirm = async (): Promise<void> => {
    if (!asked) return
    setBusy(true)
    const res = await api.removePerson(asked.id, false)
    setBusy(false)
    if (res.ok) {
      setAsked(null)
      onChanged()
    } else {
      setError(res.error.message ?? account.adminRemoveFailed)
    }
  }

  return (
    <section aria-labelledby="admin-people" class="flex flex-col gap-3">
      <h2 id="admin-people" class="text-base font-semibold text-text-primary">
        {account.peopleTitle(people.length)}
      </h2>
      <Card>
        <ul class="divide-y divide-border">
          {people.map((p) => (
            <li key={p.id} class="flex items-center justify-between gap-3 px-card-x py-card-y">
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-text-primary">
                  {p.name}
                  {p.isAdmin && (
                    <span class="ml-2 text-caption text-accent-hover">{account.adminBadge}</span>
                  )}
                </p>
                <p class="text-caption text-text-muted">
                  {account.personLine(
                    p.shortId,
                    STATE_WORDS[p.state],
                    p.lastSessionAt ? p.lastSessionAt.slice(0, 10) : null,
                  )}
                </p>
              </div>
              {p.state !== 'removed' && !p.isAdmin && (
                <Button
                  variant="danger"
                  disabled={busy}
                  aria-label={account.removeLabel(p.name)}
                  onClick={() => void ask(p)}
                >
                  {account.remove}
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {asked && (
        <Card class="flex flex-col gap-3 p-4">
          <p role="alert" class="text-sm text-text-primary">
            {account.removeConfirm(asked.answer.name, asked.answer.shortId)}
          </p>
          <div class="flex gap-2">
            <Button variant="danger" loading={busy} onClick={() => void confirm()}>
              {account.removeNow}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setAsked(null)}>
              {account.cancel}
            </Button>
          </div>
        </Card>
      )}
      {error && (
        <p role="alert" class="text-caption text-danger-soft">
          {error}
        </p>
      )}
    </section>
  )
}

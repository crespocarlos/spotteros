import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import type { AdminApi, AdminPerson, RemoveAnswer } from '../../adminApi'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'

interface PeopleSectionProps {
  api: AdminApi
  people: AdminPerson[]
  onChanged: () => void
}

const STATE_WORDS: Record<AdminPerson['state'], string> = {
  active: 'Active',
  invited: 'Invited, not signed in yet',
  removed: 'Removed',
}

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
    else setError(res.error.message ?? 'Could not check that person.')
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
      setError(res.error.message ?? 'Could not remove that person.')
    }
  }

  return (
    <section aria-labelledby="admin-people" class="flex flex-col gap-3">
      <h2 id="admin-people" class="text-base font-semibold text-text-primary">
        People ({people.length})
      </h2>
      <Card>
        <ul class="divide-y divide-border">
          {people.map((p) => (
            <li key={p.id} class="flex items-center justify-between gap-3 px-card-x py-card-y">
              <div class="min-w-0">
                <p class="truncate text-sm font-semibold text-text-primary">
                  {p.name}
                  {p.isAdmin && <span class="ml-2 text-caption text-accent-hover">admin</span>}
                </p>
                <p class="text-caption text-text-muted">
                  {p.shortId} · {STATE_WORDS[p.state]}
                  {p.lastSessionAt ? ` · last workout ${p.lastSessionAt.slice(0, 10)}` : ''}
                </p>
              </div>
              {p.state !== 'removed' && !p.isAdmin && (
                <Button
                  variant="danger"
                  disabled={busy}
                  aria-label={`Remove ${p.name}`}
                  onClick={() => void ask(p)}
                >
                  Remove
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>
      {asked && (
        <Card class="flex flex-col gap-3 p-4">
          <p role="alert" class="text-sm text-text-primary">
            Remove {asked.answer.name} ({asked.answer.shortId})? They lose access now. Their data
            stays.
          </p>
          <div class="flex gap-2">
            <Button variant="danger" loading={busy} onClick={() => void confirm()}>
              Remove now
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => setAsked(null)}>
              Cancel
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

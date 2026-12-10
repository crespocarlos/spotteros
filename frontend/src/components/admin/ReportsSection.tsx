import type { JSX } from 'preact'
import type { AdminAction, ErrorGroup } from '../../adminApi'
import { Card } from '../../ui/Card'

const ACTION_WORDS: Record<string, string> = {
  create_invite: 'created invite',
  revoke_invite: 'revoked invite',
  remove_person: 'removed person',
}

/** What broke for people lately, and what admins did: both read only. */
export const ReportsSection = ({
  errors,
  activity,
}: {
  errors: ErrorGroup[]
  activity: AdminAction[]
}): JSX.Element => (
  <>
    <section aria-labelledby="admin-errors" class="flex flex-col gap-3">
      <h2 id="admin-errors" class="text-base font-semibold text-text-primary">
        App errors, last 7 days
      </h2>
      <Card>
        {errors.length === 0 ? (
          <p class="px-card-x py-card-y text-sm text-text-secondary">No errors reported.</p>
        ) : (
          <ul class="divide-y divide-border">
            {errors.map((e) => (
              <li key={`${e.message}|${e.lastSeen}`} class="px-card-x py-card-y">
                <p class="break-words text-sm text-text-primary">{e.message}</p>
                <p class="text-caption text-text-muted">
                  {e.occurrences}× · {e.people} {e.people === 1 ? 'person' : 'people'} · last{' '}
                  {e.lastSeen.slice(0, 16).replace('T', ' ')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
    <section aria-labelledby="admin-activity" class="flex flex-col gap-3">
      <h2 id="admin-activity" class="text-base font-semibold text-text-primary">
        Admin activity
      </h2>
      <Card>
        {activity.length === 0 ? (
          <p class="px-card-x py-card-y text-sm text-text-secondary">Nothing yet.</p>
        ) : (
          <ul class="divide-y divide-border">
            {activity.map((a) => (
              <li key={a.id} class="px-card-x py-card-y text-caption text-text-muted">
                {a.at.slice(0, 16).replace('T', ' ')} · {a.admin}{' '}
                {ACTION_WORDS[a.action] ?? a.action}
                {a.target ? ` ${a.target}` : ''}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  </>
)

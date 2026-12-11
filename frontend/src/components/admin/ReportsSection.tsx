import type { JSX } from 'preact'
import type { AdminAction, ErrorGroup } from '../../adminApi'
import * as account from '../../i18n/en/account'
import { Card } from '../../ui/Card'

/** `YYYY-MM-DD HH:MM` of a stored timestamp. */
const minute = (iso: string): string => iso.slice(0, 16).replace('T', ' ')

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
        {account.errorsTitle}
      </h2>
      <Card>
        {errors.length === 0 ? (
          <p class="px-card-x py-card-y text-sm text-text-secondary">{account.noErrors}</p>
        ) : (
          <ul class="divide-y divide-border">
            {errors.map((e) => (
              <li key={`${e.message}|${e.lastSeen}`} class="px-card-x py-card-y">
                <p class="break-words text-sm text-text-primary">{e.message}</p>
                <p class="text-caption text-text-muted">
                  {account.errorLine(e.occurrences, e.people, minute(e.lastSeen))}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
    <section aria-labelledby="admin-activity" class="flex flex-col gap-3">
      <h2 id="admin-activity" class="text-base font-semibold text-text-primary">
        {account.activityTitle}
      </h2>
      <Card>
        {activity.length === 0 ? (
          <p class="px-card-x py-card-y text-sm text-text-secondary">{account.noActivity}</p>
        ) : (
          <ul class="divide-y divide-border">
            {activity.map((a) => (
              <li key={a.id} class="px-card-x py-card-y text-caption text-text-muted">
                {account.activityLine(
                  minute(a.at),
                  a.admin,
                  account.actions[a.action] ?? a.action,
                  a.target,
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </section>
  </>
)

import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import type { AdminApi, AdminInvite, CreatedInvite } from '../../adminApi'
import * as account from '../../i18n/en/account'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Field } from '../../ui/Field'

interface InvitesSectionProps {
  api: AdminApi
  invites: AdminInvite[]
  onChanged: () => void
}

const STATUS_WORDS: Record<AdminInvite['status'], string> = account.inviteStatuses
const DEFAULT_DAYS = 7
const STATUS_TONE: Record<AdminInvite['status'], string> = {
  open: 'text-success-soft',
  used: 'text-text-muted',
  revoked: 'text-text-muted',
  expired: 'text-warning-soft',
}

/** The code in groups of four, easier to read out and to type; the sign-in form accepts it either way. */
const grouped = (code: string): string => code.match(/.{4}/g)?.join('-') ?? code

export const InvitesSection = ({ api, invites, onChanged }: InvitesSectionProps): JSX.Element => {
  const [name, setName] = useState('')
  const [days, setDays] = useState(String(DEFAULT_DAYS))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // The code exists in the clear only here, until it is dismissed or the page closes.
  const [created, setCreated] = useState<{ name: string; invite: CreatedInvite } | null>(null)
  const [copied, setCopied] = useState(false)

  const create = async (e: Event): Promise<void> => {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await api.createInvite(name, Number(days))
    setBusy(false)
    if (!res.ok) {
      setError(res.error.message ?? account.createFailed)
      return
    }
    setCreated({ name: name.trim(), invite: res.data })
    setCopied(false)
    setName('')
    onChanged()
  }
  const revoke = async (id: number): Promise<void> => {
    setError('')
    const res = await api.revokeInvite(id)
    if (res.ok) onChanged()
    else setError(res.error.message ?? account.revokeFailed)
  }
  const copy = async (code: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  return (
    <section aria-labelledby="admin-invites" class="flex flex-col gap-3">
      <h2 id="admin-invites" class="text-base font-semibold text-text-primary">
        {account.invitesTitle}
      </h2>
      <Card class="p-4">
        <form onSubmit={(e) => void create(e)} class="flex flex-col gap-field-gap">
          <Field id="invite-name" label={account.inviteNameLabel} required>
            {(control) => (
              <input
                {...control}
                type="text"
                maxLength={100}
                value={name}
                onInput={(e) => setName(e.currentTarget.value)}
              />
            )}
          </Field>
          <Field id="invite-days" label={account.inviteDaysLabel} hint={account.inviteDaysHint}>
            {(control) => (
              <input
                {...control}
                type="number"
                inputMode="numeric"
                min={1}
                max={30}
                value={days}
                onInput={(e) => setDays(e.currentTarget.value)}
              />
            )}
          </Field>
          <Button type="submit" loading={busy} disabled={name.trim() === ''}>
            {account.createInvite}
          </Button>
        </form>
      </Card>
      {created && (
        <Card class="flex flex-col gap-3 p-4">
          <p class="text-sm text-text-primary">
            {account.createdLead(created.name)}
            <strong>{account.createdOnce}</strong>
            {account.createdTail}
          </p>
          <p
            class="select-all break-all rounded-control bg-surface-2 px-3 py-3 font-mono text-sm text-text-primary"
            data-testid="invite-code"
          >
            {grouped(created.invite.code)}
          </p>
          <p class="text-caption text-text-muted">
            {account.validUntil(created.invite.expiresAt.slice(0, 10))}
          </p>
          <div class="flex gap-2">
            <Button variant="secondary" onClick={() => void copy(created.invite.code)}>
              {copied ? account.copied : account.copyCode}
            </Button>
            <Button variant="ghost" onClick={() => setCreated(null)}>
              {account.done}
            </Button>
          </div>
        </Card>
      )}
      {error && (
        <p role="alert" class="text-caption text-danger-soft">
          {error}
        </p>
      )}
      {invites.length > 0 && (
        <Card>
          <ul class="divide-y divide-border">
            {invites.map((i) => (
              <li key={i.id} class="flex items-center justify-between gap-3 px-card-x py-card-y">
                <div class="min-w-0">
                  <p class="truncate text-sm text-text-primary">{i.name}</p>
                  <p class="text-caption">
                    <span class={STATUS_TONE[i.status]}>{STATUS_WORDS[i.status]}</span>
                    <span class="text-text-muted">{account.until(i.expiresAt.slice(0, 10))}</span>
                  </p>
                </div>
                {i.status === 'open' && (
                  <Button
                    variant="danger"
                    aria-label={account.revokeLabel(i.name)}
                    onClick={() => void revoke(i.id)}
                  >
                    {account.revoke}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </section>
  )
}

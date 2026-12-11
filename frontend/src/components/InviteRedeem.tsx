import type { JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { accountApi, type RedeemReason } from '../accountApi'
import type { DataFailure } from '../data'
import { googleSignInOn } from '../googleSignInOn'
import * as invite from '../i18n/en/invite'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { forgetInviteCode, savedInviteCode } from '../utils/storage'

const REFUSALS: Record<RedeemReason, string> = {
  ...invite.refusals,
  email_not_verified: invite.notVerified(googleSignInOn()),
}

interface InviteRedeemProps {
  /** The code was accepted (or the address was on the list already): ask again who the person is. */
  onJoined: () => void
  onFailure: (failure: DataFailure) => void
}

/** "Have an invite code?": one field, and the person is put on the list from the address they signed in with. */
export const InviteRedeem = ({ onJoined, onFailure }: InviteRedeemProps): JSX.Element => {
  // A code typed on the sign-in screen (kept for this tab) is filled in: redeeming it still asks.
  const [code, setCode] = useState(() => savedInviteCode() ?? '')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  // The form appears because the person asked for it: the cursor goes straight to the code.
  useEffect(() => input.current?.focus(), [])
  const submit = async (e: Event): Promise<void> => {
    e.preventDefault()
    if (code.replace(/[\s-]/g, '') === '') {
      setError(invite.empty)
      return
    }
    setError('')
    setBusy(true)
    const res = await accountApi.redeemInvite(code)
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      setError(invite.offline)
      return
    }
    if (res.data.joined || res.data.reason === 'already_enrolled') {
      forgetInviteCode()
      onJoined()
    } else setError(REFUSALS[res.data.reason])
  }
  return (
    <form onSubmit={submit} class="flex w-full flex-col gap-3 text-left">
      <Field id="invite-code" label={invite.label} error={error} errorRole="alert">
        {(control) => (
          <input
            {...control}
            ref={input}
            name="code"
            type="text"
            value={code}
            onInput={(e) => setCode(e.currentTarget.value)}
            autocapitalize="off"
            autocorrect="off"
            autocomplete="off"
            spellcheck={false}
            placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx"
          />
        )}
      </Field>
      <Button type="submit" full loading={busy}>
        {busy ? invite.checking : invite.join}
      </Button>
    </form>
  )
}

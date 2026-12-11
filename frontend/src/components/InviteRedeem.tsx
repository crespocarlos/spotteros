import type { JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { accountApi, type RedeemReason } from '../accountApi'
import type { DataFailure } from '../data'
import { googleSignInOn } from '../googleSignInOn'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'
import { forgetInviteCode, savedInviteCode } from '../utils/storage'

const REFUSALS: Record<RedeemReason, string> = {
  invalid_code: 'That code is wrong, already used or expired. Check it, or ask for a new one.',
  too_many_attempts: 'Too many tries. Wait an hour, then try again.',
  already_enrolled: 'This address is already on the list.',
  removed: 'This account was removed. Email support if that is a mistake.',
  email_not_verified: `Your email address is not confirmed. Sign out, sign in with an email code${googleSignInOn() ? ' or Google' : ''}, and try again.`,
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
      setError('Enter the code you were given.')
      return
    }
    setError('')
    setBusy(true)
    const res = await accountApi.redeemInvite(code)
    setBusy(false)
    if (!res.ok) {
      onFailure(res.error)
      setError('Could not check the code. Check your connection and try again.')
      return
    }
    if (res.data.joined || res.data.reason === 'already_enrolled') {
      forgetInviteCode()
      onJoined()
    } else setError(REFUSALS[res.data.reason])
  }
  return (
    <form onSubmit={submit} class="flex w-full flex-col gap-3 text-left">
      <Field id="invite-code" label="Invite code" error={error} errorRole="alert">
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
        {busy ? 'Checking…' : 'Join'}
      </Button>
    </form>
  )
}

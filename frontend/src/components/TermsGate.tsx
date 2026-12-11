import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { accountApi } from '../accountApi'
import { TERMS_VERSION } from '../constants/copy'
import type { DataFailure } from '../data'
import * as account from '../i18n/en/account'
import * as session from '../i18n/en/session'
import { StatusScreen } from '../ui/StatusScreen'
import { HealthScreening, type ScreeningAnswer } from './HealthScreening'

export interface TermsGateProps {
  onAccepted: () => void
  onFailure: (failure: DataFailure) => void
  onLogout: () => void
  /** Someone already using the app sees why the screen appeared (a notice was added or changed). */
  returning?: boolean
  /** They accepted an older version: the notice changed. Without it (no version ever accepted) the notice is new to them. */
  updated?: boolean
}

/** What stops Continue, first unmet first; null when nothing does. */
const missing = (
  answer: ScreeningAnswer | null,
  acknowledged: boolean,
  checked: boolean,
): string | null => {
  if (!answer) return account.missingAnswer
  if (answer === 'yes' && !acknowledged) return account.missingAcknowledge
  if (!checked) return account.missingTick
  return null
}

/**
 * Before onboarding (and again when the notice changes): answer the health question, read the privacy notice
 * and tick the one line. Only the accepted version is sent; the health answer is not.
 */
export const TermsGate = ({
  onAccepted,
  onFailure,
  onLogout,
  returning = false,
  updated = false,
}: TermsGateProps): JSX.Element => {
  const [answer, setAnswer] = useState<ScreeningAnswer | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const accept = async (): Promise<void> => {
    if (busy) return
    const blocked = missing(answer, acknowledged, checked)
    if (blocked) {
      setError(blocked)
      return
    }
    setError('')
    setBusy(true)
    const res = await accountApi.acceptTerms(TERMS_VERSION)
    setBusy(false)
    if (res.ok) {
      onAccepted()
      return
    }
    onFailure(res.error)
    setError(account.saveFailed)
  }
  return (
    <StatusScreen
      title={account.termsTitle}
      action={{
        label: busy ? account.saving : account.continueLabel,
        onClick: () => void accept(),
        loading: busy,
      }}
      secondary={[{ label: account.otherAccount, onClick: onLogout }]}
    >
      {returning && (
        <p class="text-sm text-text-primary">
          {updated ? account.returningIntro : account.addedIntro}
        </p>
      )}
      <p class="text-sm">{session.disclaimer}</p>
      <HealthScreening
        answer={answer}
        acknowledged={acknowledged}
        onAnswerChange={(next) => {
          setAnswer(next)
          setAcknowledged(false)
          setError('')
        }}
        onAcknowledgedChange={setAcknowledged}
      />
      <label class="flex min-h-11 items-start gap-3 text-left text-sm text-text-primary">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => setChecked(e.currentTarget.checked)}
          class="mt-0.5 h-6 w-6 shrink-0 accent-accent"
        />
        <span>{account.label}</span>
      </label>
      <a
        href="#/privacy"
        class="inline-flex min-h-11 items-center justify-center text-sm font-semibold text-accent-hover underline"
      >
        {account.readNotice}
      </a>
      {error && (
        <p role="alert" class="text-sm text-danger-soft">
          {error}
        </p>
      )}
    </StatusScreen>
  )
}

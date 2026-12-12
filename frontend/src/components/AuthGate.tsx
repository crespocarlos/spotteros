import type { JSX, RefObject } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { type AuthData, requestEmailCode, signInWithGoogleToken, verifyEmailCode } from '../auth'
import { brand } from '../brand'
import { mapError } from '../data'
import { googleSignInOn } from '../googleSignInOn'
import { useCooldown } from '../hooks/useCooldown'
import * as app from '../i18n/en/app'
import * as session from '../i18n/en/session'
import { emailFromCredential, reserveThenSignIn } from '../inviteFirst'
import { logger } from '../logger'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'

export interface AuthGateProps {
  onAuth: (data: AuthData) => void
}

const DEFAULT_CODE_LENGTH = 6
const MAX_CODE_LENGTH = 10
/** Seconds before another code may be asked for. */
export const RESEND_SECONDS = 30

/**
 * Digits in the emailed code: `VITE_OTP_LENGTH`, which must equal the project's "Email OTP length"
 * (Supabase accepts 6 to 10). A number outside that range is clamped; anything that is not a whole
 * number is ignored and the default of six is used.
 */
export const codeLength = (raw: unknown = import.meta.env.VITE_OTP_LENGTH): number => {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) return DEFAULT_CODE_LENGTH
  return Math.min(MAX_CODE_LENGTH, Math.max(DEFAULT_CODE_LENGTH, Number(raw.trim())))
}

const isNetwork = (message: string): boolean =>
  /network|fetch|offline|failed to load|load failed|timeout|timed out/i.test(message) ||
  (typeof navigator !== 'undefined' && navigator.onLine === false)

// Only these sentences are ever shown: the provider's own message may carry internals, so it is
// read to pick a sentence and never displayed.
const messageOf = (err: unknown): string => (err instanceof Error ? err.message : '')

const codeProblem = (err: unknown): string => {
  const message = messageOf(err)
  if (/rate|limit|seconds|too many/i.test(message)) return session.tooManyCodes
  if (/expired|invalid|incorrect|wrong/i.test(message)) return session.codeWrong
  if (isNetwork(message)) return session.authOffline
  return session.codeFailed
}

// An address that is not invited is refused by the sign-in service or, once it is in, by the
// enrollment check (the "isn't on the list" screen).
const emailProblem = (err: unknown): string => {
  const message = messageOf(err)
  if (/signups? not allowed|not allowed|invite|not authorized/i.test(message))
    return session.notInvited
  if (/rate|limit|seconds|too many/i.test(message)) return session.tooManyEmails
  if (isNetwork(message)) return session.authOffline
  return session.sendFailed
}

const inviteRequired = (err: unknown): boolean => mapError(err).kind === 'invite_required'

const typed = (code: string): boolean => code.replace(/[\s-]/g, '') !== ''

/**
 * Reserve the address with the typed invite code, then run `signIn` (only when a code was typed).
 * An error from `signIn` is thrown as it is.
 */
async function withInvite<T>(
  code: string,
  email: string | null,
  signIn: () => Promise<T>,
): Promise<{ value: T } | { inviteError: string }> {
  const res = await reserveThenSignIn({ code, email, signIn })
  return res.ok ? { value: res.value } : { inviteError: res.message }
}

/** Signs in with a Google credential, reserving the address with the invite code first when one was typed. */
async function googleSignIn(
  credential: string,
  rawNonce: string,
  code: string,
): Promise<{ value: AuthData } | { inviteError: string }> {
  const signIn = () => signInWithGoogleToken(credential, rawNonce)
  if (!typed(code)) return { value: await signIn() }
  return withInvite(code, emailFromCredential(credential), signIn)
}

/** Draws the Google button once into `parentRef`; `onCredential` is read through a ref, so it sees the latest state. */
function useGoogleButton(
  on: boolean,
  parentRef: RefObject<HTMLDivElement>,
  onCredential: (credential: string, rawNonce: string) => Promise<void>,
  onUnavailable: () => void,
): void {
  const handler = useRef(onCredential)
  handler.current = onCredential
  useEffect(() => {
    const parent = parentRef.current
    if (!on || !parent) return
    // A lazy chunk: a build without Google leaves it out, and a build with it loads it only when this screen draws.
    import('../googleSignIn')
      .then(({ renderGoogleButton }) =>
        renderGoogleButton(parent, (credential, rawNonce) => handler.current(credential, rawNonce)),
      )
      .catch(() => onUnavailable())
  }, [])
}

interface InviteFieldProps {
  open: boolean
  value: string
  error: string
  inputRef: RefObject<HTMLInputElement>
  onValueChange: (value: string) => void
  onOpen: () => void
}

/** The optional invite code: typed before sign-up, it reserves the address (see inviteFirst.ts). */
const InviteField = ({ open, value, error, inputRef, onValueChange, onOpen }: InviteFieldProps) => (
  <div class="mb-4 text-left">
    {open ? (
      <Field
        id="auth-invite"
        label={session.inviteLabel}
        hint={session.inviteHint}
        error={error}
        errorRole="alert"
      >
        {(control) => (
          <input
            {...control}
            ref={inputRef}
            name="invite"
            type="text"
            value={value}
            onInput={(e) => onValueChange(e.currentTarget.value)}
            autocapitalize="off"
            autocorrect="off"
            autocomplete="off"
            spellcheck={false}
            placeholder={session.invitePlaceholder}
          />
        )}
      </Field>
    ) : (
      <Button variant="ghost" full onClick={onOpen}>
        {session.haveInvite}
      </Button>
    )}
  </div>
)

/** Where the Google button is drawn, then the divider before the emailed code. */
const GoogleButton = ({
  buttonRef,
  error,
}: {
  buttonRef: RefObject<HTMLDivElement>
  error: string
}) => (
  <>
    <div class="flex min-h-11 flex-col items-center justify-center gap-2">
      <div ref={buttonRef} />
      {error && <p class="text-caption text-text-muted">{error}</p>}
    </div>

    <div class="my-5 flex items-center gap-3 text-caption text-text-muted">
      <span class="h-px flex-1 bg-border" />
      {session.or}
      <span class="h-px flex-1 bg-border" />
    </div>
  </>
)

interface EmailStepProps {
  error: string
  loading: boolean
  onSubmit: (e: Event) => void
}

const EmailStep = ({ error, loading, onSubmit }: EmailStepProps) => (
  <form onSubmit={onSubmit} class="flex flex-col gap-3 text-left">
    <Field id="auth-email" label={session.email} error={error} hideLabel>
      {(control) => (
        <input
          {...control}
          name="email"
          type="email"
          inputmode="email"
          autocapitalize="off"
          autocorrect="off"
          autocomplete="email"
          spellcheck={false}
          placeholder={session.email}
          required
        />
      )}
    </Field>
    <Button type="submit" full loading={loading}>
      {loading ? session.sending : session.emailMe}
    </Button>
  </form>
)

interface CodeStepProps {
  length: number
  email: string
  code: string
  error: string
  notice: string
  loading: boolean
  /** Seconds before another code may be asked for. */
  cooldown: number
  onCodeChange: (raw: string) => void
  onVerify: () => void
  onResend: () => void
  onOtherEmail: () => void
}

const CodeStep = (p: CodeStepProps) => (
  <form
    onSubmit={(e) => {
      e.preventDefault()
      p.onVerify()
    }}
    class="flex flex-col gap-3 text-left"
  >
    <p class="text-sm text-text-secondary">{session.sentCode(p.length, p.email)}</p>
    <Field id="auth-code" label={session.code} error={p.error} hideLabel>
      {(control) => (
        <input
          {...control}
          name="code"
          type="text"
          inputmode="numeric"
          pattern="[0-9]*"
          maxLength={p.length}
          value={p.code}
          onInput={(e) => p.onCodeChange(e.currentTarget.value)}
          placeholder={session.code}
          autocomplete="one-time-code"
          autocapitalize="off"
          autocorrect="off"
          required
        />
      )}
    </Field>
    {p.notice && <p class="text-caption text-success-soft">{p.notice}</p>}
    <Button type="submit" full loading={p.loading}>
      {p.loading ? session.checking : session.verify}
    </Button>
    <Button variant="ghost" onClick={p.onResend} disabled={p.loading || p.cooldown > 0}>
      {p.cooldown > 0 ? session.resendIn(p.cooldown) : session.resend}
    </Button>
    <span role="status" class="sr-only">
      {p.cooldown === 0 ? session.canResend : ''}
    </span>
    <Button variant="ghost" onClick={p.onOtherEmail}>
      {session.otherEmail}
    </Button>
  </form>
)

export const AuthGate = ({ onAuth }: AuthGateProps): JSX.Element => {
  const [step, setStep] = useState<'email' | 'code'>('email')
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [googleError, setGoogleError] = useState('')
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  // The optional invite code: typed before sign-up, it reserves the address (see inviteFirst.ts).
  const [inviteOpen, setInviteOpen] = useState(false)
  const [invite, setInvite] = useState('')
  const [inviteError, setInviteError] = useState('')
  const inviteInput = useRef<HTMLInputElement>(null)
  const length = codeLength()
  const cooldown = useCooldown(RESEND_SECONDS)
  // No client id in this build: no Google button, the emailed code alone.
  const google = googleSignInOn()
  const googleRef = useRef<HTMLDivElement>(null)

  /** The hook refused the sign-up: open the invite field and say why there. */
  const askForInvite = (): void => {
    setInviteOpen(true)
    setInviteError(session.inviteRequired)
    requestAnimationFrame(() => inviteInput.current?.focus())
  }

  useGoogleButton(
    google,
    googleRef,
    async (credential, rawNonce) => {
      setError('')
      setInviteError('')
      try {
        const res = await googleSignIn(credential, rawNonce, invite)
        if ('inviteError' in res) setInviteError(res.inviteError)
        else onAuth(res.value)
      } catch (error) {
        logger.warn('google', error)
        if (inviteRequired(error)) askForInvite()
        else setError(session.googleFailed)
      }
    },
    () => setGoogleError(session.googleUnavailable),
  )

  const sendCode = async (e: Event): Promise<void> => {
    e.preventDefault()
    const address = (new FormData(e.target as HTMLFormElement).get('email') as string).trim()
    setError('')
    setInviteError('')
    setLoading(true)
    try {
      if (typed(invite)) {
        const res = await withInvite(invite, address, () => requestEmailCode(address))
        if ('inviteError' in res) {
          setInviteError(res.inviteError)
          return
        }
      } else await requestEmailCode(address)
      setEmail(address)
      setCode('')
      setStep('code')
      cooldown.start()
    } catch (err) {
      if (inviteRequired(err)) askForInvite()
      else setError(emailProblem(err))
    } finally {
      setLoading(false)
    }
  }

  const verify = async (value: string): Promise<void> => {
    if (value.length !== length) {
      setError(session.enterCode(length))
      return
    }
    setError('')
    setLoading(true)
    try {
      onAuth(await verifyEmailCode(email, value))
    } catch (err) {
      setError(codeProblem(err))
      setCode('')
      setLoading(false)
    }
  }

  // Digits only, up to the code length; the last digit submits.
  const typeCode = (raw: string): void => {
    const digits = raw.replace(/\D/g, '').slice(0, length)
    setCode(digits)
    if (digits.length === length && !loading) void verify(digits)
  }

  const resend = async (): Promise<void> => {
    setError('')
    setNotice('')
    setLoading(true)
    try {
      await requestEmailCode(email)
      setNotice(session.newCodeSent)
      cooldown.start()
    } catch (err) {
      setError(emailProblem(err))
    } finally {
      setLoading(false)
    }
  }

  return (
    // The padding is on the inner box: `.app-shell` sets its own (the safe-area insets) and would win over it here.
    <div class="app-shell flex min-h-screen items-center justify-center bg-app-bg">
      <div class="w-full max-w-sm px-4 py-8">
        <div class="w-full rounded-card border border-border bg-surface p-6 text-center">
          <div class="mb-4 flex flex-col items-center gap-2">
            <img src="/icon-192x192.png" alt="" class="h-16 w-16 rounded-card" />
            <h1 class="text-2xl font-bold text-accent-hover">{brand.name}</h1>
            <p class="text-sm text-text-secondary">{session.intro}</p>
            <p class="text-sm font-medium text-text-primary">{session.inviteOnly}</p>
          </div>

          <InviteField
            open={inviteOpen}
            value={invite}
            error={inviteError}
            inputRef={inviteInput}
            onValueChange={setInvite}
            onOpen={() => {
              setInviteOpen(true)
              requestAnimationFrame(() => inviteInput.current?.focus())
            }}
          />

          {google && <GoogleButton buttonRef={googleRef} error={googleError} />}

          {step === 'email' && <EmailStep error={error} loading={loading} onSubmit={sendCode} />}

          {step === 'code' && (
            <CodeStep
              length={length}
              email={email}
              code={code}
              error={error}
              notice={notice}
              loading={loading}
              cooldown={cooldown.remaining}
              onCodeChange={typeCode}
              onVerify={() => void verify(code)}
              onResend={resend}
              onOtherEmail={() => {
                setStep('email')
                setError('')
                setNotice('')
              }}
            />
          )}

          <a
            href="#/privacy"
            class="mt-5 inline-flex min-h-11 items-center text-sm font-semibold text-accent-hover underline"
          >
            {app.privacy}
          </a>
        </div>
      </div>
    </div>
  )
}

import type { JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { type AuthData, requestEmailCode, signInWithGoogleToken, verifyEmailCode } from '../auth'
import { brand } from '../brand'
import { DISCLAIMER } from '../constants/copy'
import { mapError } from '../data'
import { googleSignInOn } from '../googleSignInOn'
import { useCooldown } from '../hooks/useCooldown'
import { logger } from '../logger'
import { Button } from '../ui/Button'
import { Field } from '../ui/Field'

interface AuthGateProps {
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
  if (/rate|limit|seconds|too many/i.test(message))
    return 'Too many tries. Wait a minute, then ask for a new code.'
  if (/expired|invalid|incorrect|wrong/i.test(message))
    return 'That code is wrong or has expired. Check it, or ask for a new one.'
  if (isNetwork(message)) return "Can't reach the server. Check your connection and try again."
  return 'That code did not work. Check it, or ask for a new one.'
}

// An address that is not invited is refused by the sign-in service or, once it is in, by the
// enrollment check (the "isn't on the list" screen).
const emailProblem = (err: unknown): string => {
  const message = messageOf(err)
  if (/signups? not allowed|not allowed|invite|not authorized/i.test(message))
    return 'That address is not on the invite list. Use the email you were invited with.'
  if (/rate|limit|seconds|too many/i.test(message))
    return 'Too many emails. Wait a minute, then try again.'
  if (isNetwork(message)) return "Can't reach the server. Check your connection and try again."
  return 'Could not send the code. Check the address and try again.'
}

const GOOGLE_FAILED = 'Google sign-in did not work. Try again, or use an email code.'
const GOOGLE_UNAVAILABLE = 'Google sign-in is unavailable. Use an email code instead.'
/** The sign-up hook refused a new account: the address is not on the list and holds no reservation. */
const INVITE_REQUIRED = 'This app is invite-only. Enter your invite code above, then sign in again.'

const inviteRequired = (err: unknown): boolean => mapError(err).kind === 'invite_required'

type InviteModule = typeof import('../inviteFirst')

const typed = (code: string): boolean => code.replace(/[\s-]/g, '') !== ''

/**
 * Reserve the address with the typed invite code, then run `signIn` (the lazy `inviteFirst` chunk
 * is loaded only when a code was typed). An error from `signIn` is thrown as it is.
 */
async function withInvite<T>(
  code: string,
  emailOf: (m: InviteModule) => string | null,
  signIn: () => Promise<T>,
): Promise<{ value: T } | { inviteError: string }> {
  const m = await import('../inviteFirst')
  const res = await m.reserveThenSignIn({ code, email: emailOf(m), signIn })
  return res.ok ? { value: res.value } : { inviteError: res.message }
}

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
  // The Google button is drawn once; the callback reads the latest onAuth and code through refs.
  const onAuthRef = useRef(onAuth)
  onAuthRef.current = onAuth
  const inviteRef = useRef(invite)
  inviteRef.current = invite

  /** The hook refused the sign-up: open the invite field and say why there. */
  const askForInvite = (): void => {
    setInviteOpen(true)
    setInviteError(INVITE_REQUIRED)
    requestAnimationFrame(() => inviteInput.current?.focus())
  }

  useEffect(() => {
    const parent = googleRef.current
    if (!google || !parent) return
    // A lazy chunk: a build without Google leaves it out.
    import('../googleSignIn')
      .then(({ renderGoogleButton }) =>
        renderGoogleButton(parent, async (credential, rawNonce) => {
          setError('')
          setInviteError('')
          try {
            const code = inviteRef.current
            if (!typed(code)) {
              onAuthRef.current(await signInWithGoogleToken(credential, rawNonce))
              return
            }
            const res = await withInvite(
              code,
              (m) => m.emailFromCredential(credential),
              () => signInWithGoogleToken(credential, rawNonce),
            )
            if ('inviteError' in res) setInviteError(res.inviteError)
            else onAuthRef.current(res.value)
          } catch (error) {
            logger.warn('google', error)
            if (inviteRequired(error)) askForInvite()
            else setError(GOOGLE_FAILED)
          }
        }),
      )
      .catch(() => setGoogleError(GOOGLE_UNAVAILABLE))
  }, [])

  const sendCode = async (e: Event): Promise<void> => {
    e.preventDefault()
    const address = (new FormData(e.target as HTMLFormElement).get('email') as string).trim()
    setError('')
    setInviteError('')
    setLoading(true)
    try {
      if (typed(invite)) {
        const res = await withInvite(
          invite,
          () => address,
          () => requestEmailCode(address),
        )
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
      setError(`Enter the ${length}-digit code from the email.`)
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
      setNotice('A new code is on its way.')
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
            <p class="text-sm text-text-secondary">
              A training plan built around your goals, equipment and schedule: a new four-week block
              every month, and your workouts tracked in one place.
            </p>
            <p class="text-sm font-medium text-text-primary">
              Invite-only. Sign in with the email address you were invited with.
            </p>
          </div>

          <div class="mb-4 text-left">
            {inviteOpen ? (
              <Field
                id="auth-invite"
                label="Invite code"
                hint="New here? Enter the code you were given, then sign in below."
                error={inviteError}
                errorRole="alert"
              >
                {(control) => (
                  <input
                    {...control}
                    ref={inviteInput}
                    name="invite"
                    type="text"
                    value={invite}
                    onInput={(e) => setInvite(e.currentTarget.value)}
                    autocapitalize="off"
                    autocorrect="off"
                    autocomplete="off"
                    spellcheck={false}
                    placeholder="xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx-xxxx"
                  />
                )}
              </Field>
            ) : (
              <Button
                variant="ghost"
                full
                onClick={() => {
                  setInviteOpen(true)
                  requestAnimationFrame(() => inviteInput.current?.focus())
                }}
              >
                I have an invite code
              </Button>
            )}
          </div>

          {google && (
            <>
              <div class="flex min-h-11 flex-col items-center justify-center gap-2">
                <div ref={googleRef} />
                {googleError && <p class="text-caption text-text-muted">{googleError}</p>}
              </div>

              <div class="my-5 flex items-center gap-3 text-caption text-text-muted">
                <span class="h-px flex-1 bg-border" />
                or
                <span class="h-px flex-1 bg-border" />
              </div>
            </>
          )}

          {step === 'email' && (
            <form onSubmit={sendCode} class="flex flex-col gap-3 text-left">
              <Field id="auth-email" label="Email" error={error} hideLabel>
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
                    placeholder="Email"
                    required
                  />
                )}
              </Field>
              <Button type="submit" full loading={loading}>
                {loading ? 'Sending…' : 'Email me a code'}
              </Button>
            </form>
          )}

          {step === 'code' && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void verify(code)
              }}
              class="flex flex-col gap-3 text-left"
            >
              <p class="text-sm text-text-secondary">
                We sent a {length}-digit code to {email}.
              </p>
              <Field id="auth-code" label="Code" error={error} hideLabel>
                {(control) => (
                  <input
                    {...control}
                    name="code"
                    type="text"
                    inputmode="numeric"
                    pattern="[0-9]*"
                    maxLength={length}
                    value={code}
                    onInput={(e) => typeCode(e.currentTarget.value)}
                    placeholder="Code"
                    autocomplete="one-time-code"
                    autocapitalize="off"
                    autocorrect="off"
                    required
                  />
                )}
              </Field>
              {notice && <p class="text-caption text-success-soft">{notice}</p>}
              <Button type="submit" full loading={loading}>
                {loading ? 'Checking…' : 'Verify'}
              </Button>
              <Button variant="ghost" onClick={resend} disabled={loading || cooldown.remaining > 0}>
                {cooldown.remaining > 0
                  ? `Send a new code in ${cooldown.remaining} s`
                  : 'Send a new code'}
              </Button>
              <span role="status" class="sr-only">
                {cooldown.remaining === 0 ? 'You can ask for a new code.' : ''}
              </span>
              <Button
                variant="ghost"
                onClick={() => {
                  setStep('email')
                  setError('')
                  setNotice('')
                }}
              >
                Use another email
              </Button>
            </form>
          )}

          <p class="mt-5 text-caption text-text-muted">{DISCLAIMER}</p>
          <p class="mt-2 text-caption text-text-muted">
            By continuing you accept the privacy notice.
          </p>
          <a
            href="#/privacy"
            class="mt-2 inline-flex min-h-11 items-center text-sm font-semibold text-accent-hover underline"
          >
            Privacy
          </a>
        </div>
      </div>
    </div>
  )
}

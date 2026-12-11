import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import type { JSX } from 'preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as onboarding from '../i18n/en/onboarding'
import { supportHref } from '../utils/support'
import { AccountConflict } from './AccountConflict'
import { AuthUnavailable } from './AuthUnavailable'
import { ConnectionError } from './ConnectionError'
import { EmailNotVerified } from './EmailNotVerified'
import { NotEnrolled } from './NotEnrolled'
import { PreferencesError } from './PreferencesError'
import { PreferencesHolding } from './PreferencesHolding'
import { Removed } from './Removed'
import { ScheduleError } from './ScheduleError'

afterEach(cleanup)

describe('blocked screens', () => {
  it.each([
    ['NotEnrolled', NotEnrolled, "This email address isn't on the list for Spotter."],
    ['Removed', Removed, 'This account has been deactivated.'],
    ['AccountConflict', AccountConflict, /already linked to a different sign-in method/],
    ['EmailNotVerified', EmailNotVerified, /has not been confirmed yet/],
  ])('%s says why and offers another account', (_name, Screen, message) => {
    const onLogout = vi.fn()
    render(<Screen email="a@b.c" onLogout={onLogout} onJoined={vi.fn()} onFailure={vi.fn()} />)
    expect(screen.getByText(message)).toBeTruthy()
    expect(screen.getByText('Signed in as a@b.c')).toBeTruthy()
    const button = screen.getByRole('button', { name: 'Use a different account' })
    expect(button.className).toContain('min-h-11')
    fireEvent.click(button)
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('AccountConflict names Google only when the build offers it', () => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', '')
    render(<AccountConflict email="a@b.c" onLogout={vi.fn()} />)
    vi.unstubAllEnvs()
    expect(screen.getByText('Sign out, then sign in with an email code.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('Google')
  })
})

describe('retry screens', () => {
  it.each([
    ['ConnectionError', ConnectionError, "Couldn't connect", 'Retry'],
    ['AuthUnavailable', AuthUnavailable, 'Sign-in is having trouble', 'Retry'],
    ['PreferencesError', PreferencesError, "Couldn't load your preferences.", 'Retry'],
  ])('%s keeps its copy and retries', (_name, Screen, text, label) => {
    const onRetry = vi.fn()
    render(<Screen onRetry={onRetry} />)
    expect(screen.getByText(new RegExp(text))).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['load_failed', "Couldn't load your block.", 'Retry'],
    ['not_ready', "Your block isn't ready yet. Check back in a few minutes.", 'Check again'],
    ['empty', 'Your current block has no workouts.', 'Reload'],
    ['too_new', "This version of the app can't show your block.", 'Reload'],
  ] as const)('ScheduleError %s', (kind, message, label) => {
    const onRetry = vi.fn()
    render(<ScheduleError kind={kind} onRetry={onRetry} />)
    expect(screen.getByText(message)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('PreferencesHolding offers Check again, Edit my answers and Sign out', () => {
    const onCheckAgain = vi.fn()
    const onEditAnswers = vi.fn()
    const onLogout = vi.fn()
    const props = { onCheckAgain, onEditAnswers, onLogout }
    const { rerender } = render(<PreferencesHolding sub="waiting" {...props} />)
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Edit my answers' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onCheckAgain).toHaveBeenCalledTimes(1)
    expect(onEditAnswers).toHaveBeenCalledTimes(1)
    expect(onLogout).toHaveBeenCalledTimes(1)
    expect(screen.getByText(onboarding.holdingUsualWait)).toBeTruthy()
    rerender(<PreferencesHolding sub="error" {...props} />)
    expect(screen.getByText(/Email us/)).toBeTruthy()
  })
})

const noop = (): void => {}

const blocked: [string, () => JSX.Element][] = [
  [
    'NotEnrolled',
    () => <NotEnrolled email="a@b.c" onLogout={noop} onJoined={noop} onFailure={noop} />,
  ],
  ['Removed', () => <Removed onLogout={noop} />],
  ['AccountConflict', () => <AccountConflict onLogout={noop} />],
  ['EmailNotVerified', () => <EmailNotVerified onLogout={noop} />],
  ['AuthUnavailable', () => <AuthUnavailable onRetry={noop} />],
  ['ScheduleError', () => <ScheduleError kind="load_failed" onRetry={noop} />],
  ['ConnectionError', () => <ConnectionError onRetry={noop} />],
  ['PreferencesError', () => <PreferencesError onRetry={noop} />],
  [
    'PreferencesHolding',
    () => (
      <PreferencesHolding sub="waiting" onCheckAgain={noop} onEditAnswers={noop} onLogout={noop} />
    ),
  ],
]
describe('the support link', () => {
  afterEach(() => vi.unstubAllEnvs())

  it.each(blocked)('%s has a working mailto when a support address is set', (_n, draw) => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@example.com')
    render(draw())
    const link = screen.getByRole('link', { name: 'Email support' }) as HTMLAnchorElement
    expect(link.getAttribute('href')).toMatch(/^mailto:help@example\.com\?subject=Spotter%3A%20/)
    expect(link.className).toContain('min-h-11')
  })

  it.each(blocked)('%s leaves the link out and keeps its action when none is set', (_n, draw) => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', '')
    render(draw())
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.getAllByRole('button').length).toBeGreaterThan(0)
  })

  it('refuses an address that could add headers to the link', () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'a@b.co?bcc=x@y.zz')
    expect(supportHref('x')).toBeNull()
  })
})

describe('the heading', () => {
  it.each(blocked)('%s has one h1, its first line, and it has the focus', (_n, draw) => {
    render(draw())
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]?.textContent?.length).toBeGreaterThan(3)
    expect(document.activeElement).toBe(headings[0])
  })
})

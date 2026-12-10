import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { logger, setErrorReporter } from '../logger'
import { ErrorBoundary } from './ErrorBoundary'

const signOut = vi.fn()
vi.mock('../auth', () => ({ signOut: (...args: unknown[]) => signOut(...args) }))

const Bomb = (): never => {
  throw new Error('boom')
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
})
afterEach(() => {
  cleanup()
  setErrorReporter(null)
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('the error boundary', () => {
  it('shows what is inside while nothing throws', () => {
    render(
      <ErrorBoundary>
        <p>all fine</p>
      </ErrorBoundary>,
    )
    expect(screen.getByText('all fine')).toBeTruthy()
  })

  it('replaces a crashing app by the reload screen with the support contact, and reports the error once', async () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@example.org')
    const reported = vi.fn()
    setErrorReporter(reported)
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    )
    expect(await screen.findByRole('heading', { name: 'Something went wrong.' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Reload' })).toBeTruthy()
    expect(screen.getByText(/write to help@example\.org/)).toBeTruthy()
    expect(screen.queryByText(/ask the person who invited you/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Email support' }).getAttribute('href')).toMatch(
      /^mailto:help@example\.org\?subject=/,
    )
    expect(reported).toHaveBeenCalledTimes(1)
    expect(reported.mock.calls[0]?.[0]).toBe('render')
    expect(reported).toHaveBeenCalledWith('render', expect.objectContaining({ message: 'boom' }))
  })

  it('works without a support address: the reload button is still there and no contact is invented', async () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', '')
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    )
    expect(await screen.findByRole('button', { name: 'Reload' })).toBeTruthy()
    expect(screen.queryByText(/write to/)).toBeNull()
    expect(screen.getByText(/ask the person who invited you/)).toBeTruthy()
    expect(screen.queryByRole('link', { name: 'Email support' })).toBeNull()
  })

  it('offers "Sign out and start fresh" behind a confirming tap: the first tap only asks, the second signs out with data clearing and reloads', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    signOut.mockResolvedValue(undefined)
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out and start fresh' }))
    expect(signOut).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toMatch(/removes what this device stored/)
    fireEvent.click(screen.getByRole('button', { name: 'Yes, sign out and clear this device' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
    expect(signOut).toHaveBeenCalledWith({ clearData: true })
    vi.unstubAllGlobals()
  })

  it('reloads even when the sign-out itself fails', async () => {
    const reload = vi.fn()
    vi.stubGlobal('location', { ...window.location, reload })
    signOut.mockRejectedValue(new Error('offline'))
    render(
      <ErrorBoundary>
        <Bomb />
      </ErrorBoundary>,
    )
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out and start fresh' }))
    fireEvent.click(screen.getByRole('button', { name: 'Yes, sign out and clear this device' }))
    await waitFor(() => expect(reload).toHaveBeenCalled())
    vi.unstubAllGlobals()
  })
})

describe('the logger', () => {
  it('warns once per scope and reports only errors', () => {
    const reported = vi.fn()
    setErrorReporter(reported)
    logger.warn('scope-a', new Error('x'))
    logger.warn('scope-a', new Error('x'))
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(reported).not.toHaveBeenCalled()
    logger.error('scope-b', new Error('y'))
    expect(reported).toHaveBeenCalledWith('scope-b', expect.any(Error))
  })
})

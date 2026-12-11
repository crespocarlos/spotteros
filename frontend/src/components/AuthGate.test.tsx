import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { requestEmailCode, verifyEmailCode } from '../auth'
import { renderGoogleButton } from '../googleSignIn'
import { AuthGate, codeLength, RESEND_SECONDS } from './AuthGate'

vi.mock('../auth', () => ({
  requestEmailCode: vi.fn(),
  verifyEmailCode: vi.fn(),
  signInWithGoogleToken: vi.fn(),
}))
vi.mock('../googleSignIn', () => ({ renderGoogleButton: vi.fn(async () => {}) }))

beforeEach(() => {
  vi.useFakeTimers()
  vi.mocked(requestEmailCode).mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.useRealTimers()
  vi.clearAllMocks()
})

const flush = () => act(async () => {})
// One second at a time: the countdown schedules its next tick after each render.
const seconds = async (n: number) => {
  for (let i = 0; i < n; i++) await act(async () => void vi.advanceTimersByTime(1000))
}

const toCodeStep = async (onAuth = vi.fn()) => {
  render(<AuthGate onAuth={onAuth} />)
  fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } })
  fireEvent.submit(screen.getByLabelText('Email').closest('form') as HTMLFormElement)
  await flush()
  return onAuth
}

describe('the sign-in screen', () => {
  it('keeps the side padding off the page shell, whose own padding would override it', () => {
    const { container } = render(<AuthGate onAuth={vi.fn()} />)
    const shell = container.querySelector('.app-shell') as HTMLElement
    expect(shell.className).not.toMatch(/\bp[xylrtb]?-\d/)
    expect((shell.firstElementChild as HTMLElement).className).toContain('px-4')
  })

  it('says what the app is, that it is invite-only, and links privacy and the disclaimer', () => {
    render(<AuthGate onAuth={() => {}} />)
    expect(screen.getByText(/training plan built around your goals/)).toBeTruthy()
    expect(screen.getByText(/Invite-only/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Privacy' }).getAttribute('href')).toBe('#/privacy')
    expect(screen.getByText(/not medical advice/)).toBeTruthy()
  })

  it('sets the email input attributes', () => {
    render(<AuthGate onAuth={() => {}} />)
    const email = screen.getByLabelText('Email')
    expect(email.getAttribute('inputmode')).toBe('email')
    expect(email.getAttribute('autocapitalize')).toBe('off')
    expect(email.getAttribute('autocorrect')).toBe('off')
    expect(email.getAttribute('autocomplete')).toBe('email')
    expect(email.className).toContain('text-input')
  })

  it('says clearly when an address is not invited', async () => {
    vi.mocked(requestEmailCode).mockRejectedValueOnce(new Error('Signups not allowed for otp'))
    render(<AuthGate onAuth={() => {}} />)
    fireEvent.submit(screen.getByLabelText('Email').closest('form') as HTMLFormElement)
    await flush()
    expect(screen.getByText(/not on the invite list/)).toBeTruthy()
  })

  it('when the sign-up hook refuses a new address, opens the invite field and says why there', async () => {
    vi.mocked(requestEmailCode).mockRejectedValueOnce(
      new Error('This app is invite-only: enter your invite code first'),
    )
    render(<AuthGate onAuth={() => {}} />)
    expect(screen.queryByLabelText('Invite code')).toBeNull()
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'new@b.co' } })
    fireEvent.submit(screen.getByLabelText('Email').closest('form') as HTMLFormElement)
    await flush()
    expect(screen.getByLabelText('Invite code')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/invite-only\. Enter your invite code/)
    expect(screen.queryByLabelText('Code')).toBeNull()
  })

  it('offers the invite field behind a button', () => {
    render(<AuthGate onAuth={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'I have an invite code' }))
    expect(screen.getByLabelText('Invite code')).toBeTruthy()
  })

  it.each([
    ['test-client', 1],
    ['', 0],
    ['  ', 0],
  ])('with the client id %j, draws the Google button %d times', async (clientId, drawn) => {
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', clientId)
    render(<AuthGate onAuth={() => {}} />)
    await vi.dynamicImportSettled()
    await flush()
    expect(renderGoogleButton).toHaveBeenCalledTimes(drawn)
    // Without Google: the emailed code alone, no "or" divider and no "unavailable" line.
    expect(screen.queryByText('or') === null).toBe(drawn === 0)
    expect(screen.queryByText(/unavailable/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Email me a code' })).toBeTruthy()
  })

  it('limits the code to its length, digits only', async () => {
    await toCodeStep()
    const code = screen.getByLabelText('Code') as HTMLInputElement
    expect(code.maxLength).toBe(6)
    expect(code.getAttribute('inputmode')).toBe('numeric')
    fireEvent.input(code, { target: { value: '12a3' } })
    expect(code.value).toBe('123')
  })

  it('submits by itself when the last digit is typed', async () => {
    vi.mocked(verifyEmailCode).mockResolvedValue({} as never)
    const onAuth = await toCodeStep()
    const code = screen.getByLabelText('Code')
    fireEvent.input(code, { target: { value: '12345' } })
    expect(verifyEmailCode).not.toHaveBeenCalled()
    fireEvent.input(code, { target: { value: '123456' } })
    await flush()
    expect(verifyEmailCode).toHaveBeenCalledWith('a@b.co', '123456')
    expect(onAuth).toHaveBeenCalled()
  })

  it('says a wrong code is wrong and lets the person type again', async () => {
    vi.mocked(verifyEmailCode).mockRejectedValue(new Error('Token has expired or is invalid'))
    await toCodeStep()
    fireEvent.input(screen.getByLabelText('Code'), { target: { value: '000000' } })
    await flush()
    expect(screen.getByText(/wrong or has expired/)).toBeTruthy()
    expect((screen.getByLabelText('Code') as HTMLInputElement).value).toBe('')
  })

  it('disables resend for 30 s with a visible countdown, then enables it', async () => {
    await toCodeStep()
    const resend = () =>
      screen.getByRole('button', { name: /Send a new code/ }) as HTMLButtonElement
    expect(RESEND_SECONDS).toBe(30)
    expect(resend().disabled).toBe(true)
    expect(resend().textContent).toBe('Send a new code in 30 s')
    await seconds(10)
    expect(resend().textContent).toBe('Send a new code in 20 s')
    await seconds(20)
    expect(resend().disabled).toBe(false)
    expect(resend().textContent).toBe('Send a new code')
    expect(screen.getByRole('status').textContent).toMatch(/can ask for a new code/)
    fireEvent.click(resend())
    await flush()
    expect(requestEmailCode).toHaveBeenCalledTimes(2)
    expect(resend().disabled).toBe(true)
  })

  it('shows only fixed sentences for a sign-in problem, never the provider message', async () => {
    const leak = 'AuthApiError: db host pg-7.internal refused (secret-detail)'
    vi.mocked(requestEmailCode).mockRejectedValueOnce(new Error(leak))
    render(<AuthGate onAuth={() => {}} />)
    fireEvent.submit(screen.getByLabelText('Email').closest('form') as HTMLFormElement)
    await flush()
    expect(
      screen.getByText('Could not send the code. Check the address and try again.'),
    ).toBeTruthy()
    expect(document.body.textContent).not.toContain('secret-detail')

    vi.mocked(verifyEmailCode).mockRejectedValueOnce(new Error(leak))
    fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } })
    fireEvent.submit(screen.getByLabelText('Email').closest('form') as HTMLFormElement)
    await flush()
    fireEvent.input(screen.getByLabelText('Code'), { target: { value: '123456' } })
    await flush()
    expect(screen.getByText('That code did not work. Check it, or ask for a new one.')).toBeTruthy()
    expect(document.body.textContent).not.toContain('secret-detail')
  })

  it.each([
    ['Token has expired or is invalid', /wrong or has expired/],
    ['Email rate limit exceeded', /Too many tries/],
    ['Failed to fetch', /Can't reach the server/],
  ])('maps the code error "%s" to a fixed sentence', async (message, sentence) => {
    vi.mocked(verifyEmailCode).mockRejectedValueOnce(new Error(message))
    await toCodeStep()
    fireEvent.input(screen.getByLabelText('Code'), { target: { value: '123456' } })
    await flush()
    expect(screen.getByText(sentence)).toBeTruthy()
    expect(document.body.textContent).not.toContain(message)
  })

  it.each([
    ['Email rate limit exceeded', /Too many emails/],
    ['NetworkError when attempting to fetch resource.', /Can't reach the server/],
  ])('maps the email error "%s" to a fixed sentence', async (message, sentence) => {
    vi.mocked(requestEmailCode).mockRejectedValueOnce(new Error(message))
    render(<AuthGate onAuth={() => {}} />)
    fireEvent.submit(screen.getByLabelText('Email').closest('form') as HTMLFormElement)
    await flush()
    expect(screen.getByText(sentence)).toBeTruthy()
    expect(document.body.textContent).not.toContain(message)
  })
})

describe('the code length', () => {
  it.each([
    [undefined, 6],
    ['6', 6],
    ['8', 8],
    [' 8 ', 8],
    ['10', 10],
    ['4', 6],
    ['12', 10],
    ['abc', 6],
    ['', 6],
    ['7.5', 6],
    ['-8', 6],
  ])('reads %j as %d', (raw, expected) => {
    expect(codeLength(raw)).toBe(expected)
  })

  it('is six when the variable is not set', async () => {
    await toCodeStep()
    expect((screen.getByLabelText('Code') as HTMLInputElement).maxLength).toBe(6)
    expect(screen.getByText(/We sent a 6-digit code/)).toBeTruthy()
  })

  it('follows VITE_OTP_LENGTH in the input, the copy and the auto-submit', async () => {
    vi.stubEnv('VITE_OTP_LENGTH', '8')
    vi.mocked(verifyEmailCode).mockResolvedValue({} as never)
    const onAuth = await toCodeStep()
    const code = screen.getByLabelText('Code') as HTMLInputElement
    expect(code.maxLength).toBe(8)
    expect(screen.getByText(/We sent a 8-digit code/)).toBeTruthy()
    fireEvent.input(code, { target: { value: '123456' } })
    expect(verifyEmailCode).not.toHaveBeenCalled()
    fireEvent.input(code, { target: { value: '12345678' } })
    await flush()
    expect(verifyEmailCode).toHaveBeenCalledWith('a@b.co', '12345678')
    expect(onAuth).toHaveBeenCalled()
  })

  it('asks for the configured length when submitted short', async () => {
    vi.stubEnv('VITE_OTP_LENGTH', '8')
    await toCodeStep()
    fireEvent.input(screen.getByLabelText('Code'), { target: { value: '1234' } })
    fireEvent.submit(screen.getByLabelText('Code').closest('form') as HTMLFormElement)
    await flush()
    expect(screen.getByText('Enter the 8-digit code from the email.')).toBeTruthy()
  })

  it('falls back to six for an invalid value', async () => {
    vi.stubEnv('VITE_OTP_LENGTH', 'banana')
    await toCodeStep()
    expect((screen.getByLabelText('Code') as HTMLInputElement).maxLength).toBe(6)
  })
})

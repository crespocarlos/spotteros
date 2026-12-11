import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PlanOverdueNotice } from './PlanOverdueNotice'

// The block on screen ended on 28 June; today is 1 July at noon (local).
const TO_DATE = '2026-06-28'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@example.com')
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

const at = (m: number, d: number): void => {
  vi.setSystemTime(new Date(2026, m - 1, d, 12))
}

describe('PlanOverdueNotice', () => {
  it('says how many days ago the block ended and links to support when the next block is overdue', async () => {
    at(7, 1)
    render(<PlanOverdueNotice toDate={TO_DATE} />)
    expect(await screen.findByRole('heading', { name: 'Your next block is late' })).toBeTruthy()
    expect(screen.getByText(/ended 3 days ago/)).toBeTruthy()
    const link = screen.getByRole('link', { name: 'Email support' })
    expect(link.getAttribute('href')).toBe(
      `mailto:help@example.com?subject=${encodeURIComponent('Spotter: My next block is late')}`,
    )
  })

  it('leaves the support link out when no support address is set', async () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', '')
    at(7, 1)
    render(<PlanOverdueNotice toDate={TO_DATE} />)
    await screen.findByRole('heading', { name: 'Your next block is late' })
    expect(screen.queryByRole('link')).toBeNull()
  })

  it.each([
    ['due: the day after the last day (the daily run may not have come yet)', 6, 29],
    ['due: the last day', 6, 28],
    ['ok: the block is running', 6, 20],
  ])('shows nothing when %s', async (_, m, d) => {
    at(m, d)
    const { container } = render(<PlanOverdueNotice toDate={TO_DATE} />)
    // Let a lazy load, if one were started, land before checking.
    await vi.dynamicImportSettled()
    await new Promise((r) => setTimeout(r, 0))
    expect(container.textContent).toBe('')
  })
})

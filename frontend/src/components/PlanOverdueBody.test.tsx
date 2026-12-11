import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PlanOverdueBody } from './PlanOverdueBody'

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
})

// When the card shows at all is PlanView's gate (PlanView.test.tsx); this is what it says.
describe('PlanOverdueBody', () => {
  it('says how many days ago the block ended and links to support', () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', 'help@example.com')
    render(<PlanOverdueBody toDate="2026-06-28" today="2026-07-01" />)
    expect(screen.getByRole('heading', { name: 'Your next block is late' })).toBeTruthy()
    expect(screen.getByText(/ended 3 days ago/)).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Email support' }).getAttribute('href')).toBe(
      `mailto:help@example.com?subject=${encodeURIComponent('Spotter: My next block is late')}`,
    )
  })

  it('leaves the support link out when no support address is set', () => {
    vi.stubEnv('VITE_SUPPORT_EMAIL', '')
    render(<PlanOverdueBody toDate="2026-06-28" today="2026-07-01" />)
    expect(screen.getByRole('heading', { name: 'Your next block is late' })).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })
})

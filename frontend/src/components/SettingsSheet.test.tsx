import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SettingsSheet } from './SettingsSheet'

afterEach(cleanup)

// What the database answers to "am I an admin?" (the real call needs a signed-in client).
const answer = vi.hoisted(() => ({ admin: false }))
vi.mock('../data', () => ({
  data: { rpc: () => Promise.resolve({ ok: true, data: answer.admin }) },
}))

const open = (onExcluded = vi.fn(), email = 'ana@example.com') =>
  render(
    <SettingsSheet
      name="Ana"
      email={email}
      version="1.2.3"
      onPreferences={vi.fn()}
      onPrivacy={vi.fn()}
      onAdmin={vi.fn()}
      onAccount={vi.fn()}
      onExcluded={onExcluded}
      onSignOut={vi.fn()}
    />,
  )

const ROWS = ['Preferences', 'Excluded exercises', 'Privacy', 'Help and glossary', 'Sign out']

describe('SettingsSheet excluded exercises', () => {
  it('a row opens the excluded exercises', () => {
    const onExcluded = vi.fn()
    open(onExcluded)
    fireEvent.click(screen.getByRole('button', { name: 'Excluded exercises' }))
    expect(onExcluded).toHaveBeenCalledOnce()
  })
})

describe('SettingsSheet admin row', () => {
  it('shows Admin only when the database says the person is an admin', async () => {
    answer.admin = false
    open()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(screen.queryByRole('button', { name: 'Admin' })).toBeNull()
    cleanup()
    answer.admin = true
    open(vi.fn(), 'boss@example.com')
    fireEvent.click(await screen.findByRole('button', { name: 'Admin' }))
    answer.admin = false
  })
})

describe('SettingsSheet rows', () => {
  it('every action row has the same height and alignment, an icon and an accessible name', () => {
    open()
    const geometry = (el: HTMLElement) =>
      el.className
        .split(' ')
        .filter((c) => /^(min-h-|w-full|items-|gap-|px-|text-left|text-base|rounded)/.test(c))
        .sort()
        .join(' ')
    const first = geometry(screen.getByRole('button', { name: ROWS[0] as string }))
    for (const name of ROWS) {
      const row = screen.getByRole('button', { name })
      expect(row.className).toContain('min-h-14')
      expect(row.className).toContain('text-left')
      expect(row.className).toContain('text-base')
      expect(geometry(row)).toBe(first)
      expect(row.querySelectorAll('svg').length).toBeGreaterThanOrEqual(2)
    }
  })

  it('Sign out uses the danger colour on the same geometry', () => {
    open()
    expect(screen.getByRole('button', { name: 'Sign out' }).className).toContain('text-danger-soft')
  })

  it('the glossary row toggles aria-expanded and shows the terms below it', () => {
    open()
    const row = screen.getByRole('button', { name: 'Help and glossary' })
    expect(row.getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByText('Block', { selector: 'dt' })).toBeNull()
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText('Block', { selector: 'dt' })).toBeTruthy()
    fireEvent.click(row)
    expect(row.getAttribute('aria-expanded')).toBe('false')
  })

  it('has no native details element', () => {
    const { container } = open()
    expect(container.querySelector('details')).toBeNull()
  })
})

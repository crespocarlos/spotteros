import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PageHeader } from './PageHeader'

afterEach(cleanup)

describe('PageHeader', () => {
  it('has a 44 px Back button named for where it goes, with an icon and the label', () => {
    const onBack = vi.fn()
    render(<PageHeader title="Preferences" onBack={onBack} />)
    const back = screen.getByRole('button', { name: 'Back to workouts' })
    expect(back.textContent).toBe('Back')
    expect(back.querySelector('svg')).not.toBeNull()
    expect(back.className).toContain('min-h-11')
    expect(back.className).toContain('min-w-11')
    expect(back.className).toContain('active:bg-surface-2')
    expect(back.className).toContain('focus-visible:ring-2')
    fireEvent.click(back)
    expect(onBack).toHaveBeenCalledTimes(1)
  })

  it('reaches outward with a negative margin so the icon shares the title left edge', () => {
    render(<PageHeader title="Preferences" description="Update them" onBack={() => {}} />)
    const back = screen.getByRole('button')
    expect(back.className).toContain('-ml-3')
    expect(back.className).toContain('pl-3')
    for (const el of [
      screen.getByRole('heading', { name: 'Preferences' }),
      screen.getByText('Update them'),
    ]) {
      expect(el.className).not.toMatch(/(^|\s)(-?m|p)[lx]-/)
    }
  })

  it('names another destination and keeps itself below the notch', () => {
    const { container } = render(<PageHeader title="Privacy" backTo="Today" onBack={() => {}} />)
    expect(screen.getByRole('button', { name: 'Back to Today' })).toBeTruthy()
    expect(container.querySelector('header')?.className).toContain('page-header')
  })
})

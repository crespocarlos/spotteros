import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { Card } from './Card'
import { Icon } from './Icon'

afterEach(cleanup)

describe('Card', () => {
  it('has the accent border only while active', () => {
    const { rerender } = render(<Card>body</Card>)
    expect(screen.getByText('body').className).toContain('border-border')
    rerender(<Card active>body</Card>)
    expect(screen.getByText('body').className).toContain('border-accent')
  })
})

describe('Icon', () => {
  it('is hidden from assistive technology unless it has a label', () => {
    const { container, rerender } = render(<Icon name="close" />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    rerender(<Icon name="stats" label="Stats" />)
    expect(screen.getByRole('img', { name: 'Stats' })).toBeTruthy()
  })

  it('draws every icon the app uses at the requested size', () => {
    for (const name of ['stats', 'back', 'close', 'play', 'check', 'clock'] as const) {
      const { container, unmount } = render(<Icon name={name} size={16} />)
      const svg = container.querySelector('svg')
      expect(svg?.getAttribute('width')).toBe('16')
      expect(svg?.children.length).toBeGreaterThan(0)
      unmount()
    }
  })
})

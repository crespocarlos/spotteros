import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { Icon } from './Icon'

afterEach(cleanup)

describe('Icon', () => {
  it('is hidden from assistive technology unless it has a label', () => {
    const { container, rerender } = render(<Icon name="close" />)
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    rerender(<Icon name="stats" label="Stats" />)
    expect(screen.getByRole('img', { name: 'Stats' })).toBeTruthy()
  })
})

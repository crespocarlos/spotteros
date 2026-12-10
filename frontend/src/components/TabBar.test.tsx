import { cleanup, render } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { TabBar } from './TabBar'

afterEach(cleanup)

describe('TabBar', () => {
  it('is opaque, with no blur and no alpha to composite', () => {
    const { container } = render(<TabBar route="today" onSelect={() => {}} />)
    const nav = container.querySelector('nav') as HTMLElement
    expect(nav.classList.contains('tab-bar')).toBe(true)
    expect(nav.classList.contains('bg-surface')).toBe(true)
    expect(nav.className).not.toMatch(/backdrop|bg-surface\//)
  })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Segmented } from './Segmented'

afterEach(cleanup)

const OPTIONS = [1, 2, 3, 4, 5, 6, 7]
const mount = (value: number | null, onChange = vi.fn()) => {
  render(<Segmented label="Days per week" options={OPTIONS} value={value} onChange={onChange} />)
  return onChange
}

describe('Segmented', () => {
  it('is one row of seven equal cells, 44 px high, with the radius token', () => {
    mount(3)
    const group = screen.getByRole('radiogroup', { name: 'Days per week' })
    expect(group.className).toContain('grid')
    expect(group.className).toContain('grid-cols-7')
    expect(group.className).toContain('gap-1')
    expect(group.className).not.toContain('flex-wrap')
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(7)
    for (const radio of radios) {
      expect(radio.className).toContain('min-h-11')
      expect(radio.className).toContain('rounded-control')
      expect(radio.className).not.toContain('rounded-pill')
    }
  })

  it('marks the selected cell with aria-checked and bold text, not colour alone', () => {
    mount(3)
    const selected = screen.getByRole('radio', { name: '3' })
    expect(selected.getAttribute('aria-checked')).toBe('true')
    expect(selected.className).toContain('font-bold')
    expect(screen.getByRole('radio', { name: '4' }).getAttribute('aria-checked')).toBe('false')
  })

  it('selects on click and keeps one cell in the tab order', () => {
    const onChange = mount(3)
    fireEvent.click(screen.getByRole('radio', { name: '5' }))
    expect(onChange).toHaveBeenCalledWith(5)
    const tabbable = screen.getAllByRole('radio').filter((r) => r.getAttribute('tabindex') === '0')
    expect(tabbable.map((r) => r.textContent)).toEqual(['3'])
  })

  it('moves and selects with the arrow keys, wrapping at the ends', () => {
    const onChange = mount(7)
    fireEvent.keyDown(screen.getByRole('radio', { name: '7' }), { key: 'ArrowRight' })
    expect(onChange).toHaveBeenLastCalledWith(1)
    fireEvent.keyDown(screen.getByRole('radio', { name: '7' }), { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenLastCalledWith(6)
    fireEvent.keyDown(screen.getByRole('radio', { name: '7' }), { key: 'Home' })
    expect(onChange).toHaveBeenLastCalledWith(1)
  })

  it('has a tab stop on the first cell when nothing is selected', () => {
    mount(null)
    expect(screen.getByRole('radio', { name: '1' }).getAttribute('tabindex')).toBe('0')
  })
})

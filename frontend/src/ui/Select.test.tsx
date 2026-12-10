import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { Field } from './Field'
import { Select } from './Select'

afterEach(cleanup)

describe('Select', () => {
  it('removes the native arrow, is 44 px tall with 16 px text and a focus ring', () => {
    render(
      <Select aria-label="Day">
        <option>1</option>
      </Select>,
    )
    const select = screen.getByLabelText('Day')
    for (const c of [
      'appearance-none',
      'min-h-11',
      'text-input',
      'pr-10',
      'focus-visible:ring-2',
    ]) {
      expect(select.className).toContain(c)
    }
  })

  it('draws a chevron 12 px from the right edge, centred on the control itself', () => {
    const { container } = render(
      <Select aria-label="Day">
        <option>1</option>
      </Select>,
    )
    const chevron = container.querySelector('svg')?.parentElement as HTMLElement
    expect(chevron.className).toContain('right-3')
    expect(chevron.className).toContain('inset-y-0')
    expect(chevron.className).toContain('items-center')
    expect(chevron.className).toContain('pointer-events-none')
    // The chevron sits in a wrapper that holds only the select, so a margin around the field cannot move it.
    expect(chevron.parentElement?.className).toContain('relative')
    expect(chevron.parentElement?.children).toHaveLength(2)
  })

  it('takes the label, hint and error wiring from Field', () => {
    render(
      <Field id="goal" label="Goal" hint="Pick one" error="Pick a goal.">
        {(control) => (
          <Select {...control}>
            <option>A</option>
          </Select>
        )}
      </Field>,
    )
    const select = screen.getByLabelText('Goal')
    expect(select.tagName).toBe('SELECT')
    expect(select.getAttribute('aria-invalid')).toBe('true')
    expect((select.getAttribute('aria-describedby') ?? '').split(' ')).toHaveLength(2)
    expect(select.className).toContain('border-danger')
    expect(select.className).toContain('appearance-none')
  })
})

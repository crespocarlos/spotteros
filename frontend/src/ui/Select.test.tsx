import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { Select } from './Select'

afterEach(cleanup)

describe('Select', () => {
  it('is 44 px tall with 16 px text', () => {
    render(
      <Select aria-label="Day">
        <option>1</option>
      </Select>,
    )
    const select = screen.getByLabelText('Day')
    expect(select.className).toContain('min-h-11')
    expect(select.className).toContain('text-input')
  })
})

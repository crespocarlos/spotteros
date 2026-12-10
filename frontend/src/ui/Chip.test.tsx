import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Chip } from './Chip'

afterEach(cleanup)

describe('Chip', () => {
  it('is a 44 px toggle that reports its pressed state', () => {
    const onClick = vi.fn()
    const { rerender } = render(
      <Chip selected={false} onClick={onClick}>
        Knee
      </Chip>,
    )
    const chip = screen.getByRole('button', { name: 'Knee' })
    expect(chip.className).toContain('min-h-11')
    expect(chip.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(chip)
    expect(onClick).toHaveBeenCalledTimes(1)
    rerender(
      <Chip selected onClick={onClick}>
        Knee
      </Chip>,
    )
    expect(screen.getByRole('button', { name: 'Knee' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('colours the selected state by tone', () => {
    const classes = (tone: 'accent' | 'warning' | 'danger'): string => {
      const { unmount } = render(
        <Chip selected tone={tone} onClick={() => {}}>
          x
        </Chip>,
      )
      const name = screen.getByRole('button').className
      unmount()
      return name
    }
    expect(classes('accent')).toContain('border-accent')
    expect(classes('warning')).toContain('border-warning')
    expect(classes('danger')).toContain('border-danger')
  })
})

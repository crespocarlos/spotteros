import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Button } from './Button'

afterEach(cleanup)

describe('Button', () => {
  it('is at least 44 px tall in every size and fills the width on request', () => {
    const { rerender } = render(<Button>Go</Button>)
    expect(screen.getByRole('button').className).toContain('min-h-11')
    rerender(<Button size="lg">Go</Button>)
    expect(screen.getByRole('button').className).toContain('min-h-14')
    rerender(
      <Button size="icon" aria-label="Close">
        x
      </Button>,
    )
    expect(screen.getByRole('button', { name: 'Close' }).className).toMatch(/min-h-11.*min-w-11/)
    rerender(<Button full>Go</Button>)
    expect(screen.getByRole('button').className).toContain('w-full')
  })

  it('has primary, secondary, ghost, danger and success looks', () => {
    const looks = new Set<string>()
    for (const variant of ['primary', 'secondary', 'ghost', 'danger', 'success'] as const) {
      const { unmount } = render(<Button variant={variant}>Go</Button>)
      looks.add(screen.getByRole('button').className)
      unmount()
    }
    expect(looks.size).toBe(5)
    render(<Button>Go</Button>)
    expect(screen.getByRole('button').className).toContain('bg-accent')
  })

  it('is a button that does not submit unless told to, and calls onClick', () => {
    const onClick = vi.fn()
    render(<Button onClick={onClick}>Go</Button>)
    const button = screen.getByRole('button') as HTMLButtonElement
    expect(button.type).toBe('button')
    fireEvent.click(button)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('ignores clicks and says so when disabled', () => {
    const onClick = vi.fn()
    render(
      <Button disabled onClick={onClick}>
        Go
      </Button>,
    )
    const button = screen.getByRole('button') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.click(button)
    expect(onClick).not.toHaveBeenCalled()
  })

  it('is disabled and busy while loading, with a spinner that is hidden from screen readers', () => {
    const { container } = render(<Button loading>Saving…</Button>)
    const button = screen.getByRole('button') as HTMLButtonElement
    expect(button.disabled).toBe(true)
    expect(button.getAttribute('aria-busy')).toBe('true')
    expect(container.querySelector('[aria-hidden="true"].animate-spin')).not.toBeNull()
    expect(screen.getByText('Saving…')).toBeTruthy()
  })

  it('is not busy when idle', () => {
    render(<Button>Go</Button>)
    expect(screen.getByRole('button').hasAttribute('aria-busy')).toBe(false)
  })
})

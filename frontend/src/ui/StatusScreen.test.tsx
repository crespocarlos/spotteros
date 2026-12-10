import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { StatusScreen } from './StatusScreen'

afterEach(cleanup)

describe('StatusScreen', () => {
  it('shows the logo, the body and the primary action', () => {
    const onClick = vi.fn()
    const { container } = render(
      <StatusScreen title="Offline." action={{ label: 'Retry', onClick }}>
        <p>No connection.</p>
      </StatusScreen>,
    )
    expect(container.querySelector('img')).not.toBeNull()
    expect(screen.getByText('No connection.')).toBeTruthy()
    const retry = screen.getByRole('button', { name: 'Retry' })
    expect(retry.className).toContain('min-h-11')
    fireEvent.click(retry)
    expect(onClick).toHaveBeenCalledTimes(1)
  })

  it('keeps the side padding off the page shell, whose own padding would override it', () => {
    // `.app-shell` is unlayered CSS and wins over a Tailwind padding class on the same element: the text then
    // touches the screen edge on a phone (found by the browser tests, e2e/).
    const { container } = render(
      <StatusScreen title="Offline.">
        <p>No connection.</p>
      </StatusScreen>,
    )
    const shell = container.querySelector('.app-shell') as HTMLElement
    expect(shell.className).not.toMatch(/\bp[xlr]?-\d/)
    expect((shell.firstElementChild as HTMLElement).className).toContain('px-6')
  })

  it('has no buttons when there is nothing to do', () => {
    render(
      <StatusScreen title="Gone.">
        <p>Deactivated.</p>
      </StatusScreen>,
    )
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('renders the title as the only h1 and focuses it on mount', () => {
    render(
      <StatusScreen title="This account has been deactivated.">
        <p>More.</p>
      </StatusScreen>,
    )
    const headings = screen.getAllByRole('heading', { level: 1 })
    expect(headings).toHaveLength(1)
    expect(headings[0]?.textContent).toBe('This account has been deactivated.')
    expect(document.activeElement).toBe(headings[0])
  })
})

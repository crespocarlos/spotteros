import { cleanup, render, screen } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import type { RestApi } from '../hooks/useRest'
import { RestBar } from './RestBar'
import { TimerBar } from './TimerBar'
import { Toast, toastBottom } from './Toast'

afterEach(cleanup)

const rest: RestApi = {
  remaining: 60,
  total: 90,
  done: false,
  start: () => {},
  addTime: () => {},
  skip: () => {},
  dismiss: () => {},
  cancelFor: () => {},
}

describe('the bottom stack', () => {
  it('puts the timer bar on --bar-bottom, which carries the home-indicator inset', () => {
    render(<TimerBar startedAt={Date.now()} />)
    expect((screen.getByRole('button') as HTMLElement).style.bottom).toBe('var(--bar-bottom)')
  })

  it('positions the rest bar with the .rest-bar rule (above the timer, see index.css)', () => {
    render(<RestBar rest={rest} />)
    expect(screen.getByRole('timer').classList.contains('rest-bar')).toBe(true)
  })

  it('stacks the toast above each bar that is showing, and only those', () => {
    expect(toastBottom({ timer: false, rest: false })).toBe('calc(var(--bar-bottom))')
    expect(toastBottom({ timer: true, rest: false })).toBe(
      'calc(var(--bar-bottom) + var(--timer-bar-h) + var(--bar-gap))',
    )
    expect(toastBottom({ timer: true, rest: true })).toBe(
      'calc(var(--bar-bottom) + var(--timer-bar-h) + var(--bar-gap) + var(--rest-bar-h) + var(--bar-gap))',
    )
  })

  it('renders the toast at that offset and with the safe-area margins class', () => {
    render(
      <Toast
        toast={{ message: 'Saved' }}
        onDismiss={() => {}}
        stack={{ timer: true, rest: true }}
      />,
    )
    const el = screen.getByRole('status') as HTMLElement
    expect(el.style.bottom).toContain('var(--rest-bar-h)')
    expect(el.classList.contains('toast')).toBe(true)
  })

  it('the done state is an opaque, high-contrast panel: no monospace, no +15 s, a clear Dismiss', () => {
    render(<RestBar rest={{ ...rest, remaining: 0, done: true }} />)
    const bar = screen.getByRole('timer')
    expect(bar.className).toContain('bg-success-strong')
    expect(bar.className).toContain('text-white')
    expect(bar.className).not.toMatch(/bg-\S+\/\d/)
    const title = screen.getByText('Rest over', { selector: 'p' })
    expect(title.className).toContain('text-xl')
    expect(title.className).toContain('font-bold')
    expect(title.className).not.toContain('font-mono')
    expect(title.parentElement?.className ?? '').not.toContain('font-mono')
    expect(screen.getByText('Start your next set')).toBeTruthy()
    expect(screen.queryByText(/\+15/)).toBeNull()
    const dismiss = screen.getByRole('button', { name: 'Dismiss' }).className
    expect(dismiss).toContain('min-h-11')
    expect(dismiss).toContain('rounded-full')
  })
})

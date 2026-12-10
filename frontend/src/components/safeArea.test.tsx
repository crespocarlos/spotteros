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

  it('insets the rest bar as a rounded, padded card on an opaque surface', () => {
    render(<RestBar rest={rest} />)
    const cls = screen.getByRole('timer').className
    for (const c of [
      'rounded-card',
      'px-4',
      'py-3',
      'border',
      'shadow-floating',
      'bg-surface-float',
    ]) {
      expect(cls).toContain(c)
    }
    expect(cls).toContain('border-time/60')
    expect(cls).toContain('border-[1.5px]')
    expect(cls).not.toMatch(/bg-\S+\/\d/)
    expect(cls).not.toContain('backdrop-blur')
  })

  it('keeps 8 px between +15 s and Skip and gives the progress track room', () => {
    const { container } = render(<RestBar rest={rest} />)
    expect(container.querySelector('.gap-2')).not.toBeNull()
    expect(container.querySelector('.motion-rest-progress')?.parentElement?.className).toContain(
      'h-1.5',
    )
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

  it('the +15 s and Skip controls are filled pills with no border, 44 px high', () => {
    render(<RestBar rest={rest} />)
    for (const name of ['+15 s', 'Skip']) {
      const cls = screen.getByRole('button', { name }).className
      expect(cls).toContain('rounded-full')
      expect(cls).toContain('min-h-11')
      expect(cls).toContain('bg-white/15')
      expect(cls).not.toMatch(/(^|\s)border/)
    }
    // The countdown is the hero: 28 px, tabular figures, not monospace.
    const time = screen.getByText('1:00')
    expect(time.className).toContain('text-[1.75rem]')
    expect(time.className).toContain('tabular-nums')
    expect(time.className).not.toContain('font-mono')
  })

  it('both states share one box and there is no scrim element', () => {
    const { container, rerender } = render(<RestBar rest={rest} />)
    expect(container.querySelector('[data-rest-scrim]')).toBeNull()
    const bar = screen.getByRole('timer')
    expect(bar.className).toContain('z-40')
    expect(container.children).toHaveLength(2) // the bar and the status line, nothing else
    const box = (el: HTMLElement): string =>
      el.className
        .split(' ')
        .filter((c) =>
          /^(rest-bar|fixed|z-40|mx-auto|max-w-md|flex|flex-col|justify-center|gap-2|rounded-card|border-\[1\.5px\]|px-4|py-3|shadow-floating)$/.test(
            c,
          ),
        )
        .sort()
        .join(' ')
    const running = box(bar)
    rerender(<RestBar rest={{ ...rest, remaining: 0, done: true }} />)
    expect(box(screen.getByRole('timer'))).toBe(running)
    expect(running).toContain('rest-bar')
    expect(running).toContain('justify-center')
  })

  it('the timer pill and the toast share the raised surface', () => {
    render(<TimerBar startedAt={Date.now()} />)
    const pill = screen.getByRole('button').className
    expect(pill).toContain('bg-surface-float')
    expect(pill).toContain('shadow-floating')
    cleanup()
    render(<Toast toast={{ message: 'Saved' }} onDismiss={() => {}} />)
    expect(screen.getByRole('status').firstElementChild?.className).toContain('bg-surface-float')
  })
})

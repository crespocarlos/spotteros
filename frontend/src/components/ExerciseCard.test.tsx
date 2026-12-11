import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openSheet, resetSheets } from '../sheets'
import type { Exercise } from '../types'
import { setsStore } from '../utils/setsStore'
import { ExerciseCard, type ExerciseCardProps, type SetsConfig } from './ExerciseCard'

vi.mock('../sheets', async (original) => ({
  ...(await original<typeof import('../sheets')>()),
  openSheet: vi.fn(),
}))

const bench: Exercise = {
  id: 'bench',
  name: 'Bench Press',
  prescription: '4 / 6 to 8',
  rest: '90s',
  sets: 4,
  logging: 'weight_reps',
}
const plank: Exercise = {
  name: 'Plank on ball',
  prescription: '3 / 12 back and forth',
  rest: '90s',
}
const ROW = 'day-0-ex-0'
const WIDTH = 300
let now = 0

beforeEach(() => {
  now = 0
  localStorage.clear()
  setsStore.reset()
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
})
afterEach(() => {
  cleanup()
  resetSheets()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const props = (extra: Partial<ExerciseCardProps> = {}): ExerciseCardProps => ({
  exercise: bench,
  checked: false,
  onToggle: vi.fn(),
  onHowTo: vi.fn(),
  open: true,
  onOpen: vi.fn(),
  sets: {
    storageKey: 'block-1',
    rowKey: ROW,
    last: undefined,
    onSetDone: vi.fn(),
    onSwiped: vi.fn(),
  },
  ...extra,
})
const preview = (extra: Partial<ExerciseCardProps> = {}): ExerciseCardProps =>
  props({ sets: undefined, onToggle: undefined, open: undefined, onOpen: undefined, ...extra })

const swipe = (el: Element, from: number, to: number): void => {
  fireEvent.pointerDown(el, { pointerId: 1, clientX: from, clientY: 50 })
  for (let i = 1; i <= 4; i++) {
    now = 100 * i
    fireEvent.pointerMove(el, { pointerId: 1, clientX: from + ((to - from) * i) / 4, clientY: 50 })
  }
  fireEvent.pointerUp(el, { pointerId: 1, clientX: to, clientY: 50 })
}

const surface = (container: Element): HTMLElement => {
  const el = container.querySelector('.touch-pan-y') as HTMLElement
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({ width: WIDTH } as DOMRect)
  return el
}

const pressed = (n: number): string | null =>
  screen
    .getByRole('button', { name: new RegExp(`^(Confirm set|Set|Undo set) ${n}\\b`) })
    .getAttribute('aria-pressed')

describe('the grid of a card', () => {
  it('is two columns, a title block and How to, with 16 px left and right and 12 px above and below', () => {
    const { container } = render(<ExerciseCard {...preview()} />)
    const grid = container.querySelector('[role="group"]') as HTMLElement
    expect(grid.className).toMatch(/\bgrid\b/)
    expect(grid.className).toContain('grid-cols-[minmax(0,1fr)_3rem]')
    expect(grid.className).toMatch(/\bpx-card-x\b/)
    expect(grid.className).toMatch(/\bpy-card-y\b/)
    expect(grid.getAttribute('aria-label')).toBe('Bench Press')
  })

  it('names the exercise at 14 px semibold and never truncates or clamps it', () => {
    render(<ExerciseCard {...preview()} />)
    const title = screen.getByText('Bench Press')
    expect(title.className).toContain('text-card-title')
    expect(title.className).toContain('font-semibold')
    expect(title.className).toContain('break-words')
    expect(title.className).not.toMatch(/truncate|line-clamp|ellipsis/)
  })

  it('puts "How to" on the first line as a 44 px button taken out of the flow, so it adds no height', () => {
    const onHowTo = vi.fn()
    render(<ExerciseCard {...preview({ onHowTo })} />)
    const how = screen.getByRole('button', { name: 'How to: Bench Press' })
    expect(how.textContent).toBe('How to')
    expect(how.querySelector('svg')).toBeNull()
    for (const c of ['h-11', 'text-card-title', 'font-semibold', 'justify-end']) {
      expect(how.className).toContain(c)
    }
    // Its group (with the Feedback icon, when there is one) is out of the flow, in a relative cell.
    const group = how.parentElement as HTMLElement
    expect(group.className).toContain('absolute')
    expect((group.parentElement as HTMLElement).className).toContain('relative')
    fireEvent.click(how)
    expect(onHowTo).toHaveBeenCalledTimes(1)
  })
})

describe('the meta line', () => {
  it('a preview shows the prescription, the rest, the note and the spoken form; no progress', () => {
    render(<ExerciseCard {...preview({ exercise: plank })} />)
    expect(screen.getByText('3 × 12').closest('[data-meta]')).not.toBeNull()
    expect(screen.getByText('90 s rest')).toBeTruthy()
    expect(screen.getByText('back and forth')).toBeTruthy()
    expect(screen.getByText('3 sets of 12 reps')).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
  })

  it('falls back to the raw text when the prescription cannot be read', () => {
    render(
      <ExerciseCard
        {...preview({ exercise: { name: 'Hold', prescription: 'until it burns', rest: '30s' } })}
      />,
    )
    expect(screen.getByText('until it burns')).toBeTruthy()
  })

  it('a collapsed started row shows the prescription and "0/4" with a dot per set, labelled as one image', () => {
    const { container } = render(<ExerciseCard {...props({ open: false })} />)
    expect(screen.getByText('4 × 6–8')).toBeTruthy()
    const progress = screen.getByRole('img', { name: '0 of 4 sets done' })
    expect(progress.textContent).toBe('0/4')
    expect(container.querySelectorAll('[data-progress] .rounded-pill')).toHaveLength(4)
    expect(screen.queryByText(/90 s rest/)).toBeNull()
  })

  it('counts the sets done, and draws no dots for more than five sets', () => {
    setsStore.bind('block-1')
    setsStore.update(ROW, () => [{ weight: 60, reps: 8, done: true }, null])
    const { container, rerender } = render(<ExerciseCard {...props({ open: false })} />)
    expect(screen.getByRole('img', { name: '1 of 4 sets done' })).toBeTruthy()
    expect(container.querySelectorAll('[data-progress] .bg-success')).toHaveLength(1)
    rerender(<ExerciseCard {...props({ open: false, exercise: { ...bench, sets: 8 } })} />)
    expect(screen.getByRole('img', { name: '1 of 8 sets done' })).toBeTruthy()
    expect(container.querySelectorAll('[data-progress] .rounded-pill')).toHaveLength(0)
  })

  it('a done row shows a check at the left edge of the meta line instead of the progress', () => {
    const { container } = render(<ExerciseCard {...props({ open: false, checked: true })} />)
    const meta = container.querySelector('[data-meta]') as HTMLElement
    expect(meta.firstElementChild?.getAttribute('data-meta-icon')).not.toBeNull()
    expect(screen.queryByRole('img', { name: /sets done/ })).toBeNull()
    expect(screen.getByText(/Done, 4 sets/)).toBeTruthy()
  })

  it('an open row shows the prescription and the rest, and the circles show the progress', () => {
    render(<ExerciseCard {...props()} />)
    expect(screen.getByText('90 s rest')).toBeTruthy()
    expect(screen.queryByRole('img', { name: /sets done/ })).toBeNull()
    expect(screen.getAllByRole('button', { name: /^(Confirm set|Set) \d of 4/ })).toHaveLength(4)
  })
})

describe('opening a card', () => {
  it('a preview has no button that opens it', () => {
    const { container } = render(<ExerciseCard {...preview()} />)
    expect(container.querySelector('[data-head]')?.tagName).toBe('DIV')
    expect(screen.queryByRole('button', { name: /^Confirm set|^Weight and reps/ })).toBeNull()
  })

  it('a started card is a button that says whether it is open and asks to open or close', () => {
    const onOpen = vi.fn()
    render(<ExerciseCard {...props({ open: false, onOpen })} />)
    const head = screen.getByRole('button', { name: /^Bench Press/, expanded: false })
    expect(head.getAttribute('aria-controls')).toBeTruthy()
    fireEvent.click(head)
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('button', { name: /^Confirm set 1/ })).toBeNull()
  })

  it('opens from the keyboard: the header is a native button', () => {
    render(<ExerciseCard {...props({ open: false })} />)
    expect(screen.getByRole('button', { name: /^Bench Press/ }).tagName).toBe('BUTTON')
  })

  it('keeps the focus on its own header when it closes with the focus inside', () => {
    const view = render(<ExerciseCard {...props()} />)
    const circle = screen.getByRole('button', { name: /^Confirm set 1 of 4/ })
    circle.focus()
    expect(document.activeElement).toBe(circle)
    view.rerender(<ExerciseCard {...props({ open: false })} />)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Bench Press/ }))
  })

  it('does not scroll the page when it is first drawn open', () => {
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    render(<ExerciseCard {...props()} />)
    expect(scroll).not.toHaveBeenCalled()
  })

  it('scrolls the least that shows it, smoothly, when it opens on its own; at once under reduced motion', () => {
    vi.useFakeTimers()
    const scroll = vi.fn()
    Element.prototype.scrollIntoView = scroll
    const view = render(<ExerciseCard {...props({ open: false })} />)
    view.rerender(<ExerciseCard {...props()} />)
    vi.advanceTimersByTime(300)
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' })
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener() {},
      removeEventListener() {},
    }))
    view.rerender(<ExerciseCard {...props({ open: false })} />)
    view.rerender(<ExerciseCard {...props()} />)
    vi.advanceTimersByTime(10)
    expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest', behavior: 'auto' })
    vi.useRealTimers()
  })
})

describe('the value pill', () => {
  it('shows what the next set will use and opens the editor sheet with the exercise and its row', () => {
    render(<ExerciseCard {...props()} />)
    const pill = screen.getByRole('button', { name: /^Weight and reps for Bench Press/ })
    expect(pill.textContent).toBe('Add kg · 8 reps')
    expect(pill.getAttribute('aria-haspopup')).toBe('dialog')
    fireEvent.click(pill)
    expect(openSheet).toHaveBeenCalledWith('setEditor', {
      exercise: bench,
      storageKey: 'block-1',
      rowKey: ROW,
      last: undefined,
    })
  })

  it('starts at the suggested weight and reps and says why, until the person changes either', () => {
    const last = [1, 2, 3, 4].map((set_index) => ({
      exercise_key: 'bench',
      session_id: 7,
      set_index,
      weight_kg: 60,
      reps: 8,
      rpe: null,
    }))
    const reason = '+2.5 kg: you hit 8 reps on every set, now aim for 6'
    const sets: SetsConfig = {
      storageKey: 'block-1',
      rowKey: ROW,
      last,
      suggestion: { weightKg: 62.5, reps: 6, reason },
      onSetDone: vi.fn(),
    }
    render(<ExerciseCard {...props({ sets })} />)
    const pill = screen.getByRole('button', { name: /^Weight and reps for Bench Press/ })
    // The reps come from the suggestion, not from last time's 8, so the pill shows what the reason names.
    expect(pill.textContent).toBe('62.5 kg × 6')
    expect(screen.getByText(reason)).toBeTruthy()

    act(() => setsStore.update(`${ROW}::ctl`, () => [{ weight: 62.5, reps: 7, done: false }]))
    expect(pill.textContent).toBe('62.5 kg × 7')
    expect(screen.queryByText(reason)).toBeNull()
  })

  it('is drawn 28 px high in a 44 px hit area, on its own line at the right', () => {
    render(<ExerciseCard {...props()} />)
    const pill = screen.getByRole('button', { name: /^Weight and reps for/ })
    expect(pill.className).toContain('min-h-11')
    expect(pill.firstElementChild?.className).toContain('py-1')
    expect(pill.parentElement?.className).toContain('justify-end')
  })
})

describe('the swipe', () => {
  it('has no big check: the circles are the check', () => {
    render(<ExerciseCard {...props()} />)
    expect(screen.queryByRole('button', { name: /^Mark .* as done/ })).toBeNull()
  })

  it('does nothing in a preview', () => {
    const p = preview()
    const { container } = render(<ExerciseCard {...p} />)
    expect(container.querySelector('.touch-pan-y')).not.toBeNull()
    swipe(surface(container), 250, 20)
    expect(setsStore.get(ROW)).toEqual([])
  })

  it('confirms every set not yet confirmed, completes the exercise once and says how many it confirmed', () => {
    const p = props()
    const { container } = render(<ExerciseCard {...p} />)
    fireEvent.click(screen.getByRole('button', { name: /Confirm set 1 of 4/ }))
    swipe(surface(container), 250, 20)
    expect(p.onToggle).toHaveBeenCalledTimes(1)
    expect(p.sets?.onSetDone).toHaveBeenCalledTimes(1) // the hand tap only: the swipe starts the rest through onToggle
    expect(p.sets?.onSwiped).toHaveBeenCalledWith(3)
    for (const n of [1, 2, 3, 4]) expect(pressed(n)).toBe('true')
    expect(setsStore.get(ROW).filter((e) => e?.done)).toHaveLength(4)
  })

  it('swiping a collapsed row confirms its sets too', () => {
    const p = props({ open: false })
    const { container } = render(<ExerciseCard {...p} />)
    swipe(surface(container), 250, 20)
    expect(p.onToggle).toHaveBeenCalledTimes(1)
    expect(p.sets?.onSwiped).toHaveBeenCalledWith(4)
    expect(setsStore.get(ROW).filter((e) => e?.done)).toHaveLength(4)
  })

  it('swiping back unconfirms only the sets the swipe confirmed', () => {
    const first = props()
    const view = render(<ExerciseCard {...first} />)
    fireEvent.click(screen.getByRole('button', { name: /Confirm set 1 of 4/ }))
    swipe(surface(view.container), 250, 20)
    const second = props({ checked: true })
    view.rerender(<ExerciseCard {...second} />)
    swipe(surface(view.container), 40, 290)
    expect(second.onToggle).toHaveBeenCalledTimes(1)
    expect(second.sets?.onSwiped).not.toHaveBeenCalled()
    expect(pressed(1)).toBe('true')
    for (const n of [2, 3, 4]) expect(pressed(n)).toBe('false')
  })

  it('a tap on a set takes it out of the swipe record: swiping back keeps it', () => {
    const view = render(<ExerciseCard {...props()} />)
    swipe(surface(view.container), 250, 20)
    fireEvent.click(screen.getByRole('button', { name: /Undo set 2/ }))
    fireEvent.click(screen.getByRole('button', { name: /Confirm set 2 of 4/ }))
    view.rerender(<ExerciseCard {...props({ checked: true })} />)
    swipe(surface(view.container), 40, 290)
    expect(pressed(2)).toBe('true')
    expect(pressed(3)).toBe('false')
  })

  it('keeps the swipe record in the on-device draft, never in the sets that are sent', () => {
    const view = render(<ExerciseCard {...props()} />)
    swipe(surface(view.container), 250, 20)
    const draft = JSON.parse(localStorage.getItem('block-1::sets') ?? '{}')
    expect(draft[`${ROW}::swp`]).toHaveLength(4)
    expect(draft[ROW].every((e: { done: boolean }) => e.done)).toBe(true)
  })
})

describe('a done card', () => {
  it('is green, not dimmed or struck through', () => {
    const { container } = render(<ExerciseCard {...props({ open: false, checked: true })} />)
    const wrapper = container.querySelector('[data-swipe-row]') as HTMLElement
    expect(wrapper.className).toContain('border-success/50')
    expect(container.querySelector('.bg-success\\/15')).not.toBeNull()
    expect(container.innerHTML).not.toContain('line-through')
    expect(container.innerHTML).not.toContain('opacity-50')
    expect(screen.getByRole('group', { name: 'Bench Press' }).getAttribute('data-done')).toBe(
      'true',
    )
  })
})

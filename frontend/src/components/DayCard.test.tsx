import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exerciseApi } from '../exerciseApi'
import { type PlanActions, PlanActionsContext } from '../planActions'
import type { SheetProps } from '../sheets'
import * as sheets from '../sheets'
import type { Day } from '../types'
import { setsStore } from '../utils/setsStore'
import { DayCard } from './DayCard'

const day: Day = {
  title: 'Push day',
  exercises: [
    { name: 'Bench', prescription: '3 / 8', rest: '90s' },
    { name: 'Press', prescription: '3 / 8', rest: '60s' },
  ],
}

const onRestStart = vi.fn()
const onRestCancel = vi.fn()

const card = (props: Partial<Parameters<typeof DayCard>[0]> = {}) => (
  <DayCard
    day={day}
    dayIdx={0}
    activeDay={null}
    isRecommended={false}
    log={{}}
    logLastDone={{}}
    logReady={true}
    saving={false}
    storageKey="workout_1"
    onStart={() => {}}
    onReset={() => {}}
    onDone={() => {}}
    onRestStart={onRestStart}
    onRestCancel={onRestCancel}
    {...props}
  />
)

beforeEach(() => {
  localStorage.clear()
  setsStore.reset()
  onRestStart.mockReset()
  onRestCancel.mockReset()
})
afterEach(cleanup)

const confirm = (n: number, name: string): HTMLElement =>
  screen.getByRole('button', {
    name: new RegExp(`^(Confirm set ${n} of \\d+|Set ${n} of \\d+|Undo set ${n}) for ${name}`),
  })

describe('DayCard exercises', () => {
  it('confirming a set starts the rest for that exercise and undoing it cancels it by the same key', () => {
    render(card({ activeDay: 0 }))
    fireEvent.click(screen.getByRole('button', { name: /^Press/ }))
    fireEvent.click(confirm(1, 'Press'))
    expect(onRestStart).toHaveBeenCalledWith('60s', 'day-0-ex-1')
    fireEvent.click(confirm(1, 'Press'))
    expect(onRestCancel).toHaveBeenCalledWith('day-0-ex-1')
    expect(onRestStart).toHaveBeenCalledTimes(1)
  })

  it('keeps working when storage throws', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fail = (): never => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: fail, setItem: fail, removeItem: fail })
    render(card({ activeDay: 0 }))
    fireEvent.click(confirm(1, 'Bench'))
    expect(onRestStart).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalled()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })
})

describe('DayCard sequential sets', () => {
  it('a tap on a later set confirms nothing and starts no rest', () => {
    render(card({ activeDay: 0 }))
    fireEvent.click(confirm(3, 'Bench'))
    expect(onRestStart).not.toHaveBeenCalled()
    expect(setsStore.get('day-0-ex-0').filter((e) => e?.done)).toHaveLength(0)
  })

  it('undoing an earlier set clears it and the sets after it, cancels the rest and offers Undo', () => {
    const onNotice = vi.fn()
    render(card({ activeDay: 0, onNotice }))
    for (const n of [1, 2, 3]) fireEvent.click(confirm(n, 'Bench'))
    expect(screen.getByRole('group', { name: 'Bench' }).getAttribute('data-done')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: /^Bench/ })) // the finished exercise folded away
    fireEvent.click(confirm(2, 'Bench'))
    expect(onRestCancel).toHaveBeenCalledWith('day-0-ex-0')
    expect(onNotice).toHaveBeenCalledTimes(1)
    expect(onNotice.mock.calls[0]?.[0]).toBe('2 sets cleared')
    expect(onNotice.mock.calls[0]?.[1].label).toBe('Undo')
    expect(onNotice.mock.calls[0]?.[2]).toBe(true)
    expect(confirm(1, 'Bench').getAttribute('aria-pressed')).toBe('true')
    expect(confirm(2, 'Bench').getAttribute('aria-pressed')).toBe('false')
    expect(screen.getByRole('group', { name: 'Bench' }).getAttribute('data-done')).toBe('false')
    onRestStart.mockClear()
    act(() => onNotice.mock.calls[0]?.[1].run())
    expect(setsStore.get('day-0-ex-0').filter((e) => e?.done)).toHaveLength(3)
    expect(screen.getByRole('group', { name: 'Bench' }).getAttribute('data-done')).toBe('true')
    expect(onRestStart).not.toHaveBeenCalled()
  })

  it('undoing the last confirmed set only takes back that one, with no message', () => {
    const onNotice = vi.fn()
    render(card({ activeDay: 0, onNotice }))
    for (const n of [1, 2]) fireEvent.click(confirm(n, 'Bench'))
    fireEvent.click(confirm(2, 'Bench'))
    expect(onNotice).not.toHaveBeenCalled()
    expect(confirm(1, 'Bench').getAttribute('aria-pressed')).toBe('true')
  })
})

describe('DayCard focus mode', () => {
  const header = (name: string): HTMLElement =>
    screen.getByRole('button', { name: new RegExp(`^${name}`) })

  it('opens the first exercise not done when the workout starts, and only that one', () => {
    render(card({ activeDay: 0 }))
    expect(header('Bench').getAttribute('aria-expanded')).toBe('true')
    expect(header('Press').getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('button', { name: /^Confirm set 1 of 3 for Press/ })).toBeNull()
  })

  it('finishing the open exercise opens the next one still to do', () => {
    render(card({ activeDay: 0 }))
    for (const n of [1, 2, 3]) fireEvent.click(confirm(n, 'Bench'))
    expect(header('Bench').getAttribute('aria-expanded')).toBe('false')
    expect(header('Press').getAttribute('aria-expanded')).toBe('true')
  })

  it('a tap on a collapsed row opens it and closes the other; a tap on the open one closes it', () => {
    render(card({ activeDay: 0 }))
    fireEvent.click(header('Press'))
    expect(header('Press').getAttribute('aria-expanded')).toBe('true')
    expect(header('Bench').getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(header('Press'))
    expect(header('Press').getAttribute('aria-expanded')).toBe('false')
    expect(header('Bench').getAttribute('aria-expanded')).toBe('false')
  })

  it('unconfirming a set of a finished exercise opens it again', () => {
    render(card({ activeDay: 0 }))
    for (const n of [1, 2, 3]) fireEvent.click(confirm(n, 'Bench'))
    fireEvent.click(header('Bench'))
    fireEvent.click(confirm(3, 'Bench'))
    expect(header('Bench').getAttribute('aria-expanded')).toBe('true')
  })
})

describe('DayCard placeholders and Start', () => {
  it('pulses while the history loads and shows a dash once the request has failed', () => {
    const { container, rerender } = render(card({ logReady: false }))
    expect(container.querySelector('.animate-pulse')).not.toBeNull()
    rerender(card({ logReady: false, logFailed: true }))
    expect(container.querySelector('.animate-pulse')).toBeNull()
    expect(screen.getAllByText(/—/).length).toBeGreaterThan(0)
  })

  it('Start is disabled with a hint while the plan is unconfirmed', () => {
    const onStart = vi.fn()
    render(card({ startDisabled: true, onStart }))
    const start = screen.getByText('Start') as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(screen.getByText('Updating your block…')).toBeTruthy()
    fireEvent.click(start)
    expect(onStart).not.toHaveBeenCalled()
  })
})

describe('DayCard completing by swipe and haptics', () => {
  const swipe = (el: Element, from: number, to: number): void => {
    fireEvent.pointerDown(el, { pointerId: 1, clientX: from, clientY: 50 })
    fireEvent.pointerMove(el, { pointerId: 1, clientX: (from + to) / 2, clientY: 50 })
    fireEvent.pointerMove(el, { pointerId: 1, clientX: to, clientY: 50 })
    fireEvent.pointerUp(el, { pointerId: 1, clientX: to, clientY: 50 })
  }
  const rowsOf = (container: Element): HTMLElement[] => {
    const rows = [...container.querySelectorAll('.touch-pan-y')] as HTMLElement[]
    for (const r of rows)
      vi.spyOn(r, 'getBoundingClientRect').mockReturnValue({ width: 300 } as DOMRect)
    return rows
  }

  it('a swipe right to left confirms the sets and starts the rest once; left to right takes them back and cancels it', () => {
    const { container } = render(card({ activeDay: 0 }))
    const rows = rowsOf(container)
    swipe(rows[0] as HTMLElement, 280, 100)
    expect(onRestStart).toHaveBeenCalledTimes(1)
    expect(onRestStart).toHaveBeenCalledWith('90s', 'day-0-ex-0')
    swipe(rows[0] as HTMLElement, 100, 280)
    expect(onRestCancel).toHaveBeenCalledWith('day-0-ex-0')
  })

  it('says how many sets a swipe confirmed, and Undo takes exactly those back and reopens where the focus was', () => {
    const onNotice = vi.fn()
    const { container } = render(card({ activeDay: 0, onNotice }))
    const rows = rowsOf(container)
    fireEvent.click(confirm(1, 'Bench'))
    swipe(rows[1] as HTMLElement, 280, 100) // the collapsed Press row
    expect(onNotice).toHaveBeenCalledTimes(1)
    expect(onNotice.mock.calls[0]?.[0]).toBe('3 sets confirmed')
    expect(onNotice.mock.calls[0]?.[1].label).toBe('Undo')
    expect(onNotice.mock.calls[0]?.[2]).toBe(true)
    // The open row did not change: the swipe was on another row.
    expect(screen.getByRole('button', { name: /^Bench/ }).getAttribute('aria-expanded')).toBe(
      'true',
    )
    onNotice.mock.calls[0]?.[1].run()
    expect(onRestCancel).toHaveBeenCalledWith('day-0-ex-1')
    expect(screen.getByRole('button', { name: /^Bench/ }).getAttribute('aria-expanded')).toBe(
      'true',
    )
    expect(confirm(1, 'Bench').getAttribute('aria-pressed')).toBe('true')
  })

  it('says nothing when the swipe confirmed no set', () => {
    const onNotice = vi.fn()
    const { container } = render(card({ activeDay: 0, onNotice }))
    const rows = rowsOf(container)
    for (const n of [1, 2]) fireEvent.click(confirm(n, 'Bench'))
    swipe(rows[0] as HTMLElement, 280, 100)
    expect(onNotice).toHaveBeenCalledTimes(1)
    expect(onNotice.mock.calls[0]?.[0]).toBe('1 set confirmed')
  })

  it('ticks with a haptic where vibrate exists, and not at all where it does not', () => {
    const vibrate = vi.fn()
    vi.stubGlobal('navigator', { ...navigator, vibrate })
    render(card({ activeDay: 0 }))
    fireEvent.click(confirm(1, 'Bench'))
    expect(vibrate).toHaveBeenCalledTimes(1)
    fireEvent.click(confirm(1, 'Bench'))
    expect(vibrate).toHaveBeenCalledTimes(1)
    vi.stubGlobal('navigator', { userAgent: 'x' })
    fireEvent.click(confirm(1, 'Bench'))
    expect(onRestStart).toHaveBeenCalledTimes(2)
    vi.unstubAllGlobals()
  })

  it('explains sets × reps once, in the active workout', () => {
    render(card({ activeDay: 0 }))
    expect(screen.getAllByText(/4 × 8 is 4 sets of 8 repetitions/)).toHaveLength(1)
  })
})

describe('DayCard before it is started', () => {
  const lastDone = new Date(2026, 5, 16, 12).toISOString()

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 5, 30, 12))
  })
  afterEach(() => vi.useRealTimers())

  it('the hero has the eyebrow, title, one meta line, one status line, full-width Start and Show exercises', () => {
    render(
      card({
        hero: true,
        isRecommended: true,
        log: { 'Push day': 1 },
        logLastDone: { 'Push day': lastDone },
      }),
    )
    expect(screen.getByText('Next up').className).toContain('uppercase')
    expect(screen.getByText('Push day').tagName).toBe('H3')
    expect(screen.getByText(/2 exercises · about \d+ min/)).toBeTruthy()
    expect(screen.getByText('Last done 2 weeks ago').className).toContain('text-warning-soft')
    expect(screen.getByText(/· 1 time this block/)).toBeTruthy()
    const start = screen.getByText('Start')
    expect(start.className).toContain('min-h-14')
    expect(start.className).toContain('w-full')
    expect(screen.getByText('Show exercises').className).toContain('w-full')
    expect(screen.queryByText('14d ago')).toBeNull()
  })

  it('the hero says so when the day was never done in this block', () => {
    render(card({ hero: true, isRecommended: true }))
    expect(screen.getByText('Not done yet this block')).toBeTruthy()
  })

  it('a row has the title, one muted line and a 44 px Start, with no eyebrow or pill', () => {
    render(card({ logLastDone: { 'Push day': lastDone } }))
    expect(screen.getByText('2 exercises · 2 weeks ago')).toBeTruthy()
    expect(screen.queryByText('Next up')).toBeNull()
    expect(screen.getByText('Start').className).toContain('min-h-11')
  })

  it('showing the exercises previews them and starts nothing', () => {
    const onStart = vi.fn()
    render(card({ onStart }))
    expect(screen.queryByText('Bench')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Push day/ }))
    expect(screen.getByText('Bench')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /^How to/ })).toHaveLength(2)
    // A preview has nothing to log: no circles, no pill, no button that opens a card.
    expect(screen.queryByRole('button', { name: /^Mark|^Confirm set|^Weight and reps/ })).toBeNull()
    expect(document.querySelectorAll('[data-head]')[0]?.tagName).toBe('DIV')
    expect(onRestStart).not.toHaveBeenCalled()
    expect(onStart).not.toHaveBeenCalled()
    expect(onRestStart).not.toHaveBeenCalled()
    expect(localStorage.length).toBe(0)
  })
})

describe('DayCard exercise Feedback and swaps', () => {
  const swapped: Day = {
    title: 'Push day',
    exercises: [
      {
        id: 'db-bench',
        name: 'Dumbbell Bench',
        prescription: '3 / 8',
        rest: '90s',
        day_index: 0,
        slot_index: 0,
        swapOptions: [],
        swappedFrom: { id: 'bench', name: 'Bench' },
      },
      {
        id: 'press',
        name: 'Press',
        prescription: '3 / 8',
        rest: '60s',
        day_index: 0,
        slot_index: 1,
      },
    ],
  }
  const actions = (): PlanActions => ({
    blockId: 9,
    reloadPlan: vi.fn(),
    handleFailure: vi.fn(() => false),
    notify: vi.fn(),
  })
  const withActions = (value: PlanActions, props: Partial<Parameters<typeof DayCard>[0]> = {}) => (
    <PlanActionsContext.Provider value={value}>{card(props)}</PlanActionsContext.Provider>
  )
  const opened = () =>
    vi.mocked(sheets.openSheet).mock.calls.at(-1)?.[1] as SheetProps['exerciseOptions'] | undefined

  beforeEach(() => {
    vi.spyOn(sheets, 'openSheet').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('the open row of a workout has a 44 px Feedback button with the word; a closed row has the icon', () => {
    const a = actions()
    render(withActions(a, { activeDay: 0, day: swapped }))
    const button = screen.getByRole('button', { name: 'Feedback: Dumbbell Bench' })
    expect(button.className).toContain('min-h-11')
    expect(button.textContent).toBe('Feedback')
    // The closed row: the icon alone, named for the exercise, a 44 px square.
    const icon = screen.getByRole('button', { name: 'Feedback: Press' })
    expect(icon.textContent).toBe('')
    expect(icon.className).toContain('h-11')
    expect(icon.className).toContain('w-11')
    expect(icon.querySelector('svg')).toBeTruthy()
    // One Feedback control per row, and no text says Options.
    expect(screen.getAllByRole('button', { name: /^Feedback: / })).toHaveLength(2)
    expect(document.body.textContent).not.toMatch(/\bOptions\b/)
    expect(screen.queryByRole('button', { name: /Options/ })).toBeNull()
    fireEvent.click(icon)
    expect(opened()).toMatchObject({ exercise: swapped.exercises[1], swapLocked: null })
    fireEvent.click(button)
    expect(vi.mocked(sheets.openSheet).mock.calls.at(-1)?.[0]).toBe('exerciseOptions')
    expect(opened()).toMatchObject({
      exercise: swapped.exercises[0],
      blockId: 9,
      dayIds: ['db-bench', 'press'],
      swapLocked: null,
      onChanged: a.reloadPlan,
      onFailure: a.handleFailure,
      onNotice: a.notify,
    })
  })

  it('after a set of the exercise is confirmed, Swap is locked with the reason', () => {
    render(withActions(actions(), { activeDay: 0, day: swapped }))
    fireEvent.click(confirm(1, 'Dumbbell Bench'))
    fireEvent.click(screen.getByRole('button', { name: 'Feedback: Dumbbell Bench' }))
    expect(opened()?.swapLocked).toBe('You have started this exercise. Undo its sets to swap it.')
  })

  it('before Start, every row of the day card has the Feedback icon', () => {
    render(withActions(actions(), { day: swapped, hero: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Show exercises' }))
    for (const name of ['Dumbbell Bench', 'Press']) {
      fireEvent.click(screen.getByRole('button', { name: `Feedback: ${name}` }))
      expect(vi.mocked(sheets.openSheet).mock.calls.at(-1)?.[0]).toBe('exerciseOptions')
    }
  })

  it('no Feedback without the plan actions (a read-only plan)', () => {
    render(card({ activeDay: 0, day: swapped }))
    expect(screen.queryByRole('button', { name: /^Feedback/ })).toBeNull()
    expect(screen.queryByRole('button', { name: /^Undo swap/ })).toBeNull()
    expect(screen.getByText('Swapped from Bench')).toBeTruthy()
  })

  it('a swapped row says what it replaced, and Undo ends the swap and reloads the plan', async () => {
    const unswap = vi
      .spyOn(exerciseApi, 'unswapExercise')
      .mockResolvedValue({ ok: true, data: { done: true } })
    const a = actions()
    render(withActions(a, { day: swapped, hero: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Show exercises' }))
    expect(screen.getByText('Swapped from Bench')).toBeTruthy()
    const undo = screen.getByRole('button', { name: 'Undo swap: back to Bench' })
    expect(undo.className).toContain('min-h-11')
    fireEvent.click(undo)
    await vi.waitFor(() => expect(a.reloadPlan).toHaveBeenCalled())
    expect(unswap).toHaveBeenCalledWith({ block_id: 9, day_index: 0, slot_index: 0 })
  })

  it('Undo on a swapped row with a confirmed set changes nothing and says why', () => {
    const unswap = vi.spyOn(exerciseApi, 'unswapExercise')
    const a = actions()
    render(withActions(a, { activeDay: 0, day: swapped }))
    fireEvent.click(confirm(1, 'Dumbbell Bench'))
    fireEvent.click(screen.getByRole('button', { name: 'Undo swap: back to Bench' }))
    expect(a.notify).toHaveBeenCalledWith(
      'You have started this exercise. Undo its sets to swap it.',
    )
    expect(unswap).not.toHaveBeenCalled()
  })

  it('How to on a closed row of the workout offers Feedback, which opens the Feedback sheet', () => {
    const a = actions()
    render(withActions(a, { activeDay: 0, day: swapped }))
    fireEvent.click(screen.getByRole('button', { name: /^How to.*Press/ }))
    const [id, props] = vi.mocked(sheets.openSheet).mock.calls.at(-1) ?? []
    expect(id).toBe('guidance')
    const onOptions = (props as SheetProps['guidance']).onOptions
    expect(onOptions).toBeTypeOf('function')
    onOptions?.()
    expect(vi.mocked(sheets.openSheet).mock.calls.at(-1)?.[0]).toBe('exerciseOptions')
    expect(opened()).toMatchObject({ exercise: swapped.exercises[1], swapLocked: null })
  })

  it('a previewed day (a summary row, as on Plan) has the Feedback icon on every row, the swapped label with Undo, and its How to offers Feedback', () => {
    const a = actions()
    render(withActions(a, { day: swapped }))
    fireEvent.click(screen.getByRole('button', { name: /Push day/ }))
    expect(screen.getByText('Swapped from Bench')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Undo swap: back to Bench' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Feedback: Press' }))
    expect(opened()).toMatchObject({ exercise: swapped.exercises[1], blockId: 9, swapLocked: null })
    fireEvent.click(screen.getByRole('button', { name: /^How to.*Dumbbell Bench/ }))
    const props = vi.mocked(sheets.openSheet).mock.calls.at(-1)?.[1] as SheetProps['guidance']
    props.onOptions?.()
    expect(opened()).toMatchObject({
      exercise: swapped.exercises[0],
      blockId: 9,
      dayIds: ['db-bench', 'press'],
      swapLocked: null,
    })
  })

  it('How to without the plan actions has no Feedback', () => {
    render(card({ day: swapped }))
    fireEvent.click(screen.getByRole('button', { name: /Push day/ }))
    fireEvent.click(screen.getByRole('button', { name: /^How to.*Dumbbell Bench/ }))
    const props = vi.mocked(sheets.openSheet).mock.calls.at(-1)?.[1] as SheetProps['guidance']
    expect(props.onOptions).toBeUndefined()
  })

  it('a failed Undo goes through handleFailure and leaves the row as it is', async () => {
    vi.spyOn(exerciseApi, 'unswapExercise').mockResolvedValue({
      ok: false,
      error: { kind: 'offline' },
    })
    const a = actions()
    render(withActions(a, { day: swapped, hero: true }))
    fireEvent.click(screen.getByRole('button', { name: 'Show exercises' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo swap: back to Bench' }))
    await vi.waitFor(() =>
      expect(a.notify).toHaveBeenCalledWith("Couldn't undo the swap. Nothing changed."),
    )
    expect(a.handleFailure).toHaveBeenCalledWith({ kind: 'offline' })
    expect(a.reloadPlan).not.toHaveBeenCalled()
    expect(screen.getByText('Swapped from Bench')).toBeTruthy()
  })
})

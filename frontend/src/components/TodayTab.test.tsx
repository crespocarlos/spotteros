import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as app from '../i18n/en/app'
import type { Schedule, SessionRow, SetRow } from '../types'
import { localToday } from '../utils/dates'
import { applyWeekAdjustment } from '../utils/weekAdjust'
import { DELOAD_LINE } from './BlockWeekLine'
import { TodayTab } from './TodayTab'

const loadLastSets = vi.fn()
const loadRecentSets = vi.fn()
vi.mock('../data', () => ({
  data: {
    loadLastSets: (...a: unknown[]) => loadLastSets(...a),
    loadRecentSets: (...a: unknown[]) => loadRecentSets(...a),
  },
}))
// The weight unit's server calls are not under test here.
vi.mock('../clientOps', () => ({ saveWeightUnit: vi.fn(), syncWeightUnit: vi.fn() }))

const schedule: Schedule = {
  title: 'Workout 8',
  from_date: '2026-06-01',
  to_date: '2026-06-28',
  days: ['Upper A', 'Lower A', 'Upper B'].map((title) => ({
    title,
    exercises: [
      { name: `${title} press`, prescription: '3 / 8', rest: '90s' },
      { name: `${title} row`, prescription: '3 / 10', rest: '60s' },
    ],
  })),
}
const session = (day: string, date: Date): SessionRow => ({
  id: 1,
  workout: 'Workout 8',
  day,
  duration_seconds: 1800,
  logged_at: date.toISOString(),
  effort: 3,
  user_id: 'u',
  exercise_end_at: null,
})

const onStart = vi.fn()
const onRestStart = vi.fn()
const view = (props: Partial<Parameters<typeof TodayTab>[0]> = {}) => (
  <TodayTab
    schedule={schedule}
    sessions={[]}
    sessionsReady
    sessionsFailed={false}
    log={{}}
    logLastDone={{}}
    storageKey="workout_8"
    weekDay={localToday()}
    planConfirmed
    activeDay={null}
    saving={false}
    readOnly={false}
    onStart={onStart}
    onReset={() => {}}
    onDone={() => {}}
    onRestStart={onRestStart}
    onRestCancel={() => {}}
    onSeePlan={() => {}}
    {...props}
  />
)

beforeEach(() => {
  localStorage.clear()
  onStart.mockReset()
  onRestStart.mockReset()
  loadLastSets.mockReset().mockResolvedValue({ ok: true, data: {} })
  loadRecentSets.mockReset().mockResolvedValue({ ok: true, data: [] })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 5, 20, 12))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Today', () => {
  it('with no history the first day is the hero and the others are rows below it', () => {
    render(view())
    const titles = screen.getAllByRole('heading', { level: 3 })
    expect(titles.map((t) => t.textContent)).toEqual(['Upper A'])
    expect(screen.getByText('Next up')).toBeTruthy()
    expect(screen.getByText('Not done yet this block')).toBeTruthy()
    expect(screen.getByText('2 exercises · about 15 min')).toBeTruthy()
    expect(screen.getAllByText('2 exercises · not done yet')).toHaveLength(2)
    // The hero's Start is 56 px and full width; the rows' are 44 px.
    const starts = screen.getAllByText('Start')
    expect(starts[0]?.className).toContain('min-h-14')
    expect(starts).toHaveLength(3)
  })

  it('recommends the day after the last one done, and says how long ago', () => {
    render(
      view({
        sessions: [session('Upper A', new Date(2026, 5, 17, 18))],
        logLastDone: { 'Upper A': new Date(2026, 5, 17, 18).toISOString() },
        log: { 'Upper A': 1 },
      }),
    )
    expect(screen.getAllByRole('heading', { level: 3 })[0]?.textContent).toBe('Lower A')
    expect(screen.getByText('2 exercises · 3 days ago')).toBeTruthy()
  })

  it('while the history loads: a hero-sized skeleton, every day a row, every Start disabled with a hint', () => {
    render(view({ sessionsReady: false }))
    expect(screen.queryByText('Next up')).toBeNull()
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0)
    expect(screen.getByTestId('hero-skeleton').className).toContain('h-60')
    const starts = screen.getAllByText('Start') as HTMLButtonElement[]
    expect(starts).toHaveLength(3)
    expect(starts.every((b) => b.disabled)).toBe(true)
    expect(screen.getAllByText('Loading your history…').length).toBeGreaterThan(0)
    fireEvent.click(starts[0] as HTMLElement)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('once loaded: no skeleton, the hero is the recommended day and Start works', () => {
    render(view())
    expect(screen.queryByTestId('hero-skeleton')).toBeNull()
    expect(screen.getByText('Next up')).toBeTruthy()
    expect((screen.getAllByText('Start')[0] as HTMLButtonElement).disabled).toBe(false)
    expect(screen.queryByText('Loading your history…')).toBeNull()
  })

  it('after a failed load: no "Next up", no hero, every day a plain row that can start', () => {
    render(view({ sessionsReady: false, sessionsFailed: true }))
    expect(screen.queryByText('Next up')).toBeNull()
    expect(screen.queryByTestId('hero-skeleton')).toBeNull()
    expect(screen.queryAllByRole('heading', { level: 3 })).toHaveLength(0)
    const starts = screen.getAllByText('Start') as HTMLButtonElement[]
    expect(starts).toHaveLength(3)
    expect(starts.every((b) => !b.disabled)).toBe(true)
  })

  it('disables Start with the hint while the plan is unconfirmed', () => {
    render(view({ planConfirmed: false }))
    const start = screen.getAllByText('Start')[0] as HTMLButtonElement
    expect(start.disabled).toBe(true)
    expect(screen.getAllByText('Updating your block…').length).toBeGreaterThan(0)
    fireEvent.click(start)
    expect(onStart).not.toHaveBeenCalled()
  })

  it('Start on a row starts that day', () => {
    render(view())
    fireEvent.click(screen.getAllByText('Start')[2] as HTMLElement)
    expect(onStart).toHaveBeenCalledWith(2)
  })

  it('previews the exercises of the hero and of a row, collapsed, starting nothing', () => {
    render(view())
    expect(screen.queryByText('Upper A press')).toBeNull()
    fireEvent.click(screen.getByText('Show exercises'))
    expect(screen.getByText('Upper A press')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Lower A/ }))
    expect(screen.getByText('Lower A press')).toBeTruthy()
    expect(onStart).not.toHaveBeenCalled()
    expect(onRestStart).not.toHaveBeenCalled()
    expect(screen.queryByText('Done')).toBeNull()
  })

  it('keeps the running workout in place and gives the others no Start', () => {
    render(view({ activeDay: 1 }))
    expect(screen.getByText('Done')).toBeTruthy()
    expect(screen.queryByText('Next up')).toBeNull()
    expect(screen.queryByText('Start')).toBeNull()
  })
})

// Start must not shift anything: the day in focus is one card from idle to active and back.
describe('Start does not move the screen', () => {
  const order = (container: Element): string[] =>
    [
      ...container.querySelectorAll(
        'h3, [aria-expanded]:not([aria-controls$="-detail"]) > span > span:first-child',
      ),
    ].map((el) => el.textContent ?? '')

  it('starting the first day keeps it first and the others in cycle order', () => {
    const { container, rerender } = render(view())
    const before = order(container)
    rerender(view({ activeDay: 0 }))
    expect(order(container)).toEqual(before)
  })

  it('starting a row day puts it first and leaves the others in cycle order', () => {
    const { container, rerender } = render(view())
    expect(order(container)).toEqual(['Upper A', 'Lower A', 'Upper B'])
    rerender(view({ activeDay: 2 }))
    expect(order(container)).toEqual(['Upper B', 'Upper A', 'Lower A'])
    rerender(view({ activeDay: null }))
    expect(order(container)).toEqual(['Upper A', 'Lower A', 'Upper B'])
  })

  it('reuses the same card element from idle to active and back', () => {
    const { container, rerender } = render(view())
    const card = container.querySelector('h3')?.closest('.rounded-card') as HTMLElement
    rerender(view({ activeDay: 0 }))
    expect(container.querySelector('h3')?.closest('.rounded-card')).toBe(card)
    expect(screen.getByText('Workout in progress')).toBeTruthy()
    rerender(view({ activeDay: null }))
    expect(container.querySelector('h3')?.closest('.rounded-card')).toBe(card)
    expect(screen.getByText('Next up')).toBeTruthy()
    // Finished: the hero state is back, the workout controls are closed.
    const done = screen.getByText('Done')
    expect(done.closest('[inert]')).not.toBeNull()
  })

  it('keeps the card geometry: the same padding, radius and border thickness in both states', () => {
    const { container, rerender } = render(view())
    const geometry = (): string => {
      const card = container.querySelector('h3')?.closest('.rounded-card') as HTMLElement
      const pad = card.querySelector('.p-5') as HTMLElement
      const pick = (el: HTMLElement) =>
        el.className.split(' ').filter((c) => /^(p-|px-|py-|rounded|border$|border-\d)/.test(c))
      return JSON.stringify([pick(card), pick(pad)])
    }
    const idle = geometry()
    rerender(view({ activeDay: 0 }))
    expect(geometry()).toBe(idle)
  })

  it('draws the same card layout idle-expanded and active, so Start moves nothing', () => {
    const { container, rerender } = render(view())
    fireEvent.click(screen.getByText('Show exercises'))
    const layout = (): string[] =>
      [...container.querySelectorAll('[data-swipe-row] [role="group"]')].map((el) =>
        el.className.replace(/\s+/g, ' ').trim(),
      )
    const idleRows = layout()
    expect(idleRows).toHaveLength(2)
    expect(screen.queryAllByRole('button', { name: /^Mark/ })).toHaveLength(0)
    const nodes = [...container.querySelectorAll('[data-swipe-row]')].slice(0, 2)
    rerender(view({ activeDay: 0 }))
    expect(layout()).toEqual(idleRows)
    // The very same card elements, now with a header that opens them.
    expect([...container.querySelectorAll('[data-swipe-row]')].slice(0, 2)).toEqual(nodes)
    expect(container.querySelectorAll('[data-swipe-row] button[data-head]')).toHaveLength(2)
  })

  it('asks for a View Transition when the browser has them, and still starts without', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }))
    let nameDuring: string | undefined
    let finish: () => void = () => {}
    const startViewTransition = vi.fn((cb: () => void | Promise<void>) => {
      const el = document.querySelector('[data-transition-name]') as HTMLElement
      nameDuring = el.style.viewTransitionName
      void cb()
      return { finished: new Promise<void>((r) => (finish = r)) }
    })
    ;(document as unknown as { startViewTransition: unknown }).startViewTransition =
      startViewTransition
    const { container } = render(view())
    const card = container.querySelector('h3')?.closest('.rounded-card') as HTMLElement
    // At rest the card has no name: a tab change can never capture it as its own layer.
    expect(card.style.viewTransitionName).toBeFalsy()
    fireEvent.click(screen.getAllByText('Start')[0] as HTMLElement)
    expect(startViewTransition).toHaveBeenCalledTimes(1)
    expect(nameDuring).toBe('workout-card')
    expect(card.style.viewTransitionName).toBe('workout-card')
    finish()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    expect(card.style.viewTransitionName).toBeFalsy()
    expect(onStart).toHaveBeenCalledWith(0)
    delete (document as unknown as { startViewTransition?: unknown }).startViewTransition
    onStart.mockReset()
    fireEvent.click(screen.getAllByText('Start')[0] as HTMLElement)
    expect(onStart).toHaveBeenCalledWith(0)
    vi.unstubAllGlobals()
  })
})

describe('the new block banner', () => {
  it('is silent the first time a device opens a block, then shows once for a new block', () => {
    const { rerender } = render(view())
    expect(screen.queryByText('Your new block is ready')).toBeNull()
    cleanup()
    render(view({ schedule: { ...schedule, title: 'Workout 9' } }))
    expect(screen.getByText('Your new block is ready')).toBeTruthy()
    expect(screen.getByText(/Block 9 has fresh workouts/)).toBeTruthy()
    fireEvent.click(screen.getByText('Dismiss'))
    expect(screen.queryByText('Your new block is ready')).toBeNull()
    cleanup()
    rerender(view({ schedule: { ...schedule, title: 'Workout 9' } }))
    expect(screen.queryByText('Your new block is ready')).toBeNull()
  })

  it('"See the plan" opens Plan and counts as seen', () => {
    const onSeePlan = vi.fn()
    render(view())
    cleanup()
    render(view({ schedule: { ...schedule, title: 'Workout 9' }, onSeePlan }))
    fireEvent.click(screen.getByText('See the plan'))
    expect(onSeePlan).toHaveBeenCalledTimes(1)
    expect(screen.queryByText('Your new block is ready')).toBeNull()
  })

  it('writes nothing while the saved plan is still unconfirmed', () => {
    render(view({ readOnly: true }))
    expect(localStorage.getItem('spotter_blocks_seen')).toBeNull()
  })
})

describe('the week of the block', () => {
  it('says which week it is, and marks the deload week as lighter on purpose', () => {
    const { unmount } = render(view())
    expect(screen.getByText('Week 3 of 4')).toBeTruthy()
    expect(screen.queryByText(DELOAD_LINE)).toBeNull()
    unmount()
    vi.setSystemTime(new Date(2026, 5, 23, 12))
    render(view())
    expect(screen.getByText('Week 4 of 4')).toBeTruthy()
    expect(screen.getByText(DELOAD_LINE)).toBeTruthy()
  })

  it('after a hard week: the card shows one set fewer and the line says why, once', () => {
    render(view({ schedule: applyWeekAdjustment(schedule, 'fewer'), weekAdjustment: 'fewer' }))
    expect(screen.getAllByText(app.weekAdjust.fewer)).toHaveLength(1)
    fireEvent.click(screen.getByText('Show exercises'))
    expect(screen.getAllByText('2 × 8').length).toBeGreaterThan(0)
    expect(screen.queryByText('3 × 8')).toBeNull()
  })
})

describe('the suggested weight', () => {
  const bench = {
    id: 'bench',
    name: 'Bench',
    prescription: '3 / 6 to 8',
    rest: '90s',
    sets: 3,
    logging: 'weight_reps' as const,
  }
  const withPlan: Schedule = {
    ...schedule,
    days: [{ title: 'Upper A', exercises: [bench] }],
    week_plan: [1, 2, 3, 4].map((week) => ({
      week,
      kind: week === 4 ? ('deload' as const) : ('build' as const),
      sets_multiplier: week === 4 ? 0.6 : 1,
      load_multiplier: week === 4 ? 0.9 : 1,
    })),
  }
  const rows = (session_id: number, ...kgs: number[]): SetRow[] =>
    kgs.map((weight_kg, i) => ({
      exercise_key: 'bench',
      session_id,
      set_index: i + 1,
      weight_kg,
      reps: 8,
      rpe: null,
    }))
  const lastTime = (sets: SetRow[], logged_at: string) =>
    loadLastSets.mockResolvedValue({
      ok: true,
      data: { bench: { session_id: sets[0]?.session_id, logged_at, sets } },
    })
  const pill = (name: RegExp) => screen.findByRole('button', { name })

  it('reads the week of the workout’s start day, not today, past midnight into the deload week', async () => {
    vi.setSystemTime(new Date(2026, 5, 22, 0, 30))
    lastTime(rows(5, 60, 60, 60), '2026-06-15T10:00:00Z')
    const { unmount } = render(view({ schedule: withPlan, activeDay: 0, weekDay: '2026-06-21' }))
    // Week 3, a build week: one step up, aiming for the bottom of the range the reason names.
    expect(await pill(/^Weight and reps for Bench: 62.5 kilograms, 6 reps/)).toBeTruthy()
    expect(screen.getByText('+2.5 kg: you hit 8 reps on every set, now aim for 6')).toBeTruthy()
    expect(screen.getByText('Week 3 of 4')).toBeTruthy()
    unmount()
    // A workout started today, in the deload week: 60 x 0.9 is 54, down to 52.5.
    render(view({ schedule: withPlan, activeDay: 0, weekDay: '2026-06-22' }))
    expect(await pill(/^Weight and reps for Bench: 52.5 kilograms, 8 reps/)).toBeTruthy()
    expect(screen.getByText('Deload: 90%')).toBeTruthy()
  })

  it('week 1 after a deload: back to the weight of the workouts before the lighter ones', async () => {
    vi.setSystemTime(new Date(2026, 5, 2, 12))
    lastTime(rows(9, 55, 55), '2026-05-28T10:00:00Z')
    loadRecentSets.mockResolvedValue({
      ok: true,
      data: [...rows(9, 55, 55), ...rows(8, 62.5, 62.5, 62.5)],
    })
    render(view({ schedule: withPlan, activeDay: 0, weekDay: '2026-06-02' }))
    expect(await pill(/^Weight and reps for Bench: 62.5 kilograms, 8 reps/)).toBeTruthy()
    expect(screen.getByText('Back to 62.5 kg after the deload')).toBeTruthy()
    expect(loadRecentSets).toHaveBeenCalledWith(['bench'])
  })
})

import { cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Schedule } from '../types'
import { localToday } from '../utils/dates'
import { DELOAD_LINE } from './BlockWeekLine'
import { PlanTab } from './PlanTab'

const schedule: Schedule = {
  title: 'Workout 8',
  from_date: '2026-06-01',
  to_date: '2026-06-28',
  coach_note: 'Keep your form clean.',
  days: ['Upper A', 'Lower A'].map((title) => ({
    title,
    exercises: [{ name: `${title} press`, prescription: '3 / 8', rest: '90s' }],
  })),
}
const onStartDay = vi.fn()
const view = (props: Partial<Parameters<typeof PlanTab>[0]> = {}) => (
  <PlanTab
    schedule={schedule}
    activeDay={null}
    startDisabled={false}
    nextBlockLate={false}
    weekDay={localToday()}
    onStartDay={onStartDay}
    {...props}
  />
)
const today = (y: number, m: number, d: number) => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(y, m - 1, d, 23, 30))
}

beforeEach(() => onStartDay.mockReset())
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('Plan', () => {
  it('shows day N of 28, the days left and the dates formatted, without repeating the block name', () => {
    today(2026, 6, 10)
    render(view())
    expect(screen.queryByText('Block 8')).toBeNull()
    expect(screen.getByText('Jun 1 → Jun 28 · 2 workouts')).toBeTruthy()
    expect(screen.getByText('Day 10 of 28')).toBeTruthy()
    expect(screen.getByText('18 days left')).toBeTruthy()
  })

  it('reads the week line for the workout’s day, like Today, and the headline for today', () => {
    // A workout started on the last day of week 3, still running after midnight.
    today(2026, 6, 22)
    render(view({ weekDay: '2026-06-21' }))
    expect(screen.getByText('Week 3 of 4')).toBeTruthy()
    expect(screen.queryByText(DELOAD_LINE)).toBeNull()
    expect(screen.getByText('Day 22 of 28')).toBeTruthy()
  })

  it('counts the last evening of the block as its last day', () => {
    today(2026, 6, 28)
    render(view())
    expect(screen.getByText('Day 28 of 28')).toBeTruthy()
    expect(screen.getByText('0 days left')).toBeTruthy()
  })

  it('says when the block has ended or has not begun', () => {
    today(2026, 7, 2)
    const { unmount } = render(view())
    expect(screen.getByText('This block has ended')).toBeTruthy()
    expect(screen.getByText('A new one is on its way')).toBeTruthy()
    unmount()
    // A late next block: Today carries the card, Plan points there instead of promising it.
    const late = render(view({ nextBlockLate: true }))
    expect(screen.getByText('The next one is late: see Today')).toBeTruthy()
    expect(screen.queryByText('A new one is on its way')).toBeNull()
    late.unmount()
    today(2026, 5, 30)
    render(view())
    expect(screen.getByText('Starts soon')).toBeTruthy()
  })

  it('shows the coach note when there is one, and not otherwise', async () => {
    today(2026, 6, 10)
    const { unmount } = render(view())
    expect(await screen.findByText('Keep your form clean.')).toBeTruthy()
    unmount()
    render(view({ schedule: { ...schedule, coach_note: undefined as never } }))
    expect(screen.queryByText("Coach's note")).toBeNull()
  })

  it('shows four weeks with the current one marked and week 4 as the deload', () => {
    today(2026, 6, 10)
    render(view())
    const weeks = screen.getAllByRole('listitem')
    expect(weeks.map((w) => w.textContent)).toEqual([
      'Week 1Build',
      'Week 2Build',
      'Week 3Build',
      'Week 4Deload',
    ])
    expect(weeks.filter((w) => w.getAttribute('aria-current') === 'step')).toEqual([weeks[1]])
  })

  it('shows as many weeks as the block has days for, the last one the deload', () => {
    today(2026, 6, 10)
    const { unmount } = render(view({ schedule: { ...schedule, to_date: '2026-06-14' } }))
    expect(screen.getByRole('heading', { name: 'The two weeks' })).toBeTruthy()
    expect(screen.getAllByRole('listitem').map((w) => w.textContent)).toEqual([
      'Week 1Build',
      'Week 2Deload',
    ])
    expect(screen.getByText(/Week 1 builds up\. Week 2 is lighter/)).toBeTruthy()
    expect(screen.getByText('Day 10 of 14')).toBeTruthy()
    unmount()
    render(view({ schedule: { ...schedule, to_date: '2026-07-26' } }))
    expect(screen.getByRole('heading', { name: 'The eight weeks' })).toBeTruthy()
    const weeks = screen.getAllByRole('listitem')
    expect(weeks).toHaveLength(8)
    expect(weeks[7]?.textContent).toBe('Week 8Deload')
    expect(weeks[2]?.textContent).toBe('Week 3Build')
    expect(screen.getByText(/Weeks 1 to 7 build up\. Week 8 is lighter/)).toBeTruthy()
  })

  it('marks the weeks the week plan lightens, and the deload week in the headline', () => {
    today(2026, 6, 16)
    const plan = [1, 2, 3, 4].map((week) => ({
      week,
      kind: week >= 3 ? ('deload' as const) : ('build' as const),
      sets_multiplier: week >= 3 ? 0.6 : 1,
      load_multiplier: week >= 3 ? 0.9 : 1,
    }))
    render(view({ schedule: { ...schedule, week_plan: plan } }))
    expect(screen.getAllByRole('listitem').map((w) => w.textContent)).toEqual([
      'Week 1Build',
      'Week 2Build',
      'Week 3Deload',
      'Week 4Deload',
    ])
    expect(screen.getByText(/Weeks 1 to 2 build up\. Weeks 3 and 4 are lighter/)).toBeTruthy()
    expect(screen.getByText('Week 3 of 4')).toBeTruthy()
    expect(screen.getByText(DELOAD_LINE)).toBeTruthy()
  })

  it("shows the coach's reasons with the note, the rest behind Show all when long", async () => {
    today(2026, 6, 10)
    const adaptations = ['One day less.', 'Fewer accessories.'].map((text, i) => ({
      code: `c${i}`,
      text,
    }))
    // A stored deload ratio is left out once the app scales the sets itself (the week plan).
    const stale = { code: 'deload_week', text: 'Week 4: do about 3 of every 5 sets.' }
    const week_plan = [
      { week: 4, kind: 'deload' as const, sets_multiplier: 0.6, load_multiplier: 0.9 },
    ]
    render(view({ schedule: { ...schedule, adaptations: [...adaptations, stale], week_plan } }))
    const more = await screen.findByRole('button', { name: 'Show all 3' })
    expect(more.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(more)
    expect(screen.getByText('Fewer accessories.')).toBeTruthy()
    expect(screen.queryByText(stale.text)).toBeNull()
    expect(more.getAttribute('aria-expanded')).toBe('true')
  })

  it('reads a 30-day block as four weeks and a one-day placeholder as four too', () => {
    today(2026, 6, 10)
    const { unmount } = render(view({ schedule: { ...schedule, to_date: '2026-06-30' } }))
    expect(screen.getByRole('heading', { name: 'The four weeks' })).toBeTruthy()
    expect(screen.getAllByRole('listitem')).toHaveLength(4)
    unmount()
    render(view({ schedule: { ...schedule, from_date: '2026-06-01', to_date: '2026-06-01' } }))
    expect(screen.getByRole('heading', { name: 'The four weeks' })).toBeTruthy()
    expect(screen.getByText(/Weeks 1 to 3 build up\. Week 4 is lighter/)).toBeTruthy()
  })

  it('lists every workout as a row that previews its exercises and can start instead', () => {
    today(2026, 6, 10)
    render(view())
    expect(screen.getByText('Upper A')).toBeTruthy()
    expect(screen.getByText('Lower A')).toBeTruthy()
    expect(screen.queryByText('Lower A press')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Lower A/ }))
    expect(screen.getByText('Lower A press')).toBeTruthy()
    fireEvent.click(screen.getAllByText('Start this day instead')[1] as HTMLElement)
    expect(onStartDay).toHaveBeenCalledWith(1)
  })

  it('offers no start while a workout is running', () => {
    today(2026, 6, 10)
    render(view({ activeDay: 0 }))
    expect(screen.queryByText('Start this day instead')).toBeNull()
  })

  it('notes a block written in another language than the app, naming it in itself', () => {
    today(2026, 6, 10)
    render(view({ schedule: { ...schedule, language: 'pt-BR' } }))
    expect(
      screen.getByText(
        "This block was written in Português (Brasil). The next one follows the app's language.",
      ),
    ).toBeTruthy()
    cleanup()
    // Unstamped is English, the language of this (test) build: nothing to say.
    render(view())
    expect(screen.queryByText(/This block was written in/)).toBeNull()
    cleanup()
    render(view({ schedule: { ...schedule, language: 'en' } }))
    expect(screen.queryByText(/This block was written in/)).toBeNull()
  })
})

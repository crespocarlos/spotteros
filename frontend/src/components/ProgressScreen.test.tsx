import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { data } from '../data'
import { openSheet } from '../sheets'
import type { Schedule, SessionRow, SetRow } from '../types'
import { ProgressTab } from './ProgressTab'

vi.mock('../sheets', () => ({ openSheet: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

const DAY = 86_400_000
const iso = (daysAgo: number, hour = 12): string => {
  const d = new Date(Date.now() - daysAgo * DAY)
  // A fraction of a day is an exact offset from now: pinning it to noon would put it in the future before noon.
  if (Number.isInteger(daysAgo)) d.setHours(hour, 0, 0, 0)
  return d.toISOString()
}

const schedule: Schedule = {
  title: 'Workout 7',
  from_date: new Date(Date.now() - 10 * DAY).toISOString().slice(0, 10),
  to_date: new Date(Date.now() + 18 * DAY).toISOString().slice(0, 10),
  days: [
    {
      title: 'Upper',
      estimated_minutes: 50,
      exercises: [
        {
          name: 'Bench press',
          prescription: '3 / 8',
          rest: '90s',
          id: 'bench',
          muscle_groups: ['Chest'],
        },
      ],
    },
    { title: 'Lower', estimated_minutes: 50, exercises: [] },
    { title: 'Full', estimated_minutes: 50, exercises: [] },
  ],
}

const session = (id: number, daysAgo: number, extra: Partial<SessionRow> = {}): SessionRow => ({
  id,
  workout: 'Workout 7',
  day: 'Upper',
  duration_seconds: 3000,
  logged_at: iso(daysAgo),
  effort: null,
  user_id: null,
  exercise_end_at: null,
  ...extra,
})

const view = (sessions: SessionRow[], extra: Partial<Parameters<typeof ProgressTab>[0]> = {}) =>
  render(
    <ProgressTab
      sessions={sessions}
      schedule={schedule}
      ready
      failed={false}
      onRetry={() => {}}
      experience="intermediate"
      goal="hypertrophy"
      onRate={() => {}}
      onFailure={() => false}
      {...extra}
    />,
  )

const noSets = (): void => {
  vi.spyOn(data, 'loadAllSets').mockResolvedValue({ ok: true, data: [] })
}

const openTab = async (name: string): Promise<void> => {
  fireEvent.click(await screen.findByRole('tab', { name }))
}

describe('Progress with no workouts', () => {
  beforeEach(noSets)
  it('says what unlocks each part instead of showing empty charts', async () => {
    view([])
    expect(await screen.findByText('None yet')).toBeTruthy()
    expect(screen.getByText(/Finish your first workout and it shows up here/)).toBeTruthy()
    await openTab('Charts')
    expect(screen.getByText(/Your first workout unlocks the charts/)).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
    await openTab('Exercises')
    expect(await screen.findByText(/One workout unlocks the list; two unlock a trend/)).toBeTruthy()
  })

  it('the tab bar is a tab list with the selected tab marked', async () => {
    view([])
    const list = await screen.findByRole('tablist', { name: 'Progress sections' })
    expect(within(list).getAllByRole('tab')).toHaveLength(3)
    expect(screen.getByRole('tab', { name: 'History' }).getAttribute('aria-selected')).toBe('true')
    await openTab('Charts')
    expect(screen.getByRole('tab', { name: 'Charts' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe('progress-tab-charts')
    expect(list.className).toContain('sticky')
    for (const t of screen.getAllByRole('tab')) expect(t.className).toContain('min-h-11')
  })
})

describe('Progress with one workout', () => {
  beforeEach(noSets)
  it('shows the summary, the list, and the calendar and heatmap with text alternatives', async () => {
    view([session(1, 1, { effort: 4 })])
    const summary = await screen.findByTestId('progress-summary')
    expect(within(summary).getByText('1 of 3')).toBeTruthy()
    expect(within(summary).getByText('yesterday')).toBeTruthy()
    expect(within(summary).getByText(/weeks? streak/)).toBeTruthy()
    expect(screen.getByText('Hard · 4/5')).toBeTruthy()
    expect(screen.getByRole('img', { name: /: 1 workout day, on the \d+\./ })).toBeTruthy()
    expect(screen.getByRole('img', { name: /1 workout in the last 6 months/ })).toBeTruthy()
    expect(screen.getByTestId('calendar')).toBeTruthy()
    expect(screen.getByTestId('heatmap')).toBeTruthy()
  })

  it('the charts say how many more workouts unlock them, and the weekly one already works', async () => {
    view([session(1, 1)])
    await openTab('Charts')
    expect(screen.getByText(/You trained [01] of 3 planned days this week/)).toBeTruthy()
    expect(
      screen.getByText(/Log 3 more rated workouts to see this chart \(0 of 3 so far\)/),
    ).toBeTruthy()
    expect(screen.getByText(/Log 2 more workouts to see this chart \(1 of 3 so far\)/)).toBeTruthy()
    expect(
      await screen.findByText(/Log 3 more workouts with sets to see this chart \(0 of 3 so far\)/),
    ).toBeTruthy()
    expect(screen.getByText(/Log 1 more workout with sets to see this chart/)).toBeTruthy()
  })
})

describe('Progress with many workouts', () => {
  const sessions = Array.from({ length: 40 }, (_, i) =>
    session(i + 1, 40 - i, { effort: (i % 5) + 1, day: i % 2 ? 'Upper' : 'Lower' }),
  )
  const sets: SetRow[] = sessions.flatMap((s, i) =>
    [1, 2, 3].map((n) => ({
      exercise_key: 'bench',
      session_id: s.id,
      set_index: n,
      weight_kg: 50 + i * 0.5,
      reps: 8,
      rpe: null,
    })),
  )
  beforeEach(() => {
    vi.spyOn(data, 'loadAllSets').mockResolvedValue({ ok: true, data: sets })
  })

  it('draws every chart, each with a takeaway, a summary and a hidden table', async () => {
    view(sessions)
    await openTab('Charts')
    await waitFor(() => expect(screen.getAllByRole('img').length).toBe(5))
    for (const id of ['weekly-workouts', 'effort', 'duration', 'volume']) {
      const chart = screen.getByTestId(`chart-${id}`)
      expect(chart.querySelector('svg[role="img"] title')).toBeTruthy()
      expect(chart.querySelector('svg[role="img"] desc')?.textContent?.length).toBeGreaterThan(20)
      expect(chart.querySelector('table.sr-only')).toBeTruthy()
      expect(chart.querySelector('h3')).toBeTruthy()
    }
    expect(screen.getByText(/Your last 4 rated workouts averaged/)).toBeTruthy()
    expect(
      screen.getByText(/Your last 8 workouts took 50 min, close to the 50 min planned/),
    ).toBeTruthy()
    expect(screen.getByTestId('chart-hard-sets')).toBeTruthy()
  })

  it('Exercises: the 1RM chart with records and the personal bests', async () => {
    view(sessions)
    await openTab('Exercises')
    expect(await screen.findByText(/Bench press: about/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Personal bests' })).toBeTruthy()
  })

  it('the header counts the personal records of the last 30 days once the sets are in', async () => {
    view(sessions)
    const summary = await screen.findByTestId('progress-summary')
    await waitFor(() => expect(within(summary).queryByText('–')).toBeNull())
    expect(within(summary).getByText('personal records')).toBeTruthy()
  })

  it('lists the workouts by block: only the current block is listed, the older one is in Compare blocks', async () => {
    const mixed = sessions.map((s, i) => (i < 20 ? { ...s, workout: 'Workout 6' } : s))
    view(mixed)
    const current = await screen.findByRole('button', { name: /^Block 7, .*current/ })
    expect(screen.queryByRole('button', { name: /^Block 6, / })).toBeNull()
    expect(current.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('heading', { name: /Block 7/ })).toBeTruthy()
    // 20 workouts in the current block: the latest 8, then "Show 12 more".
    const panel = document.getElementById(current.getAttribute('aria-controls') as string)
    expect(panel?.querySelectorAll('li')).toHaveLength(8)
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull()
    expect(screen.getAllByRole('button', { name: 'Show 12 more' })).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Show 12 more' }))
    expect(panel?.querySelectorAll('li')).toHaveLength(20)
    const compare = screen.getByTestId('block-compare')
    expect(within(compare).getAllByRole('row')).toHaveLength(3)
    expect(within(compare).getByRole('rowheader', { name: 'Block 6' })).toBeTruthy()
  })

  it('says the first block is in progress when there is only one', async () => {
    view([session(1, 1)])
    expect(
      await screen.findByText(/Your first block is in progress: 1 workout so far\./),
    ).toBeTruthy()
    expect(screen.queryByTestId('block-compare')).toBeNull()
  })
})

describe('rating from the list', () => {
  beforeEach(noSets)
  it('an unrated workout within 24 hours can be rated; an older one cannot', async () => {
    const onRate = vi.fn()
    view([session(1, 3), session(2, 0.2)], { onRate })
    const buttons = await screen.findAllByRole('button', { name: /Rate effort for/ })
    expect(buttons).toHaveLength(1)
    fireEvent.click(buttons[0] as HTMLElement)
    expect(openSheet).toHaveBeenCalledTimes(1)
    const [id, props] = vi.mocked(openSheet).mock.calls[0] as unknown as [
      string,
      { sessionId: number; summary: { label: string; minutes: number }; onRate: unknown },
    ]
    expect(id).toBe('effort')
    expect(props.sessionId).toBe(2)
    expect(props.summary).toMatchObject({ label: 'Upper', minutes: 50 })
    expect(props.onRate).toBe(onRate)
    expect(screen.getByText('Not rated')).toBeTruthy()
  })
})

describe('Progress when the sets cannot be read', () => {
  it('keeps the other charts, offers Retry and reports the failure', async () => {
    const onFailure = vi.fn(() => false)
    const spy = vi
      .spyOn(data, 'loadAllSets')
      .mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
    view([session(1, 1)], { onFailure })
    await openTab('Charts')
    expect(screen.getByTestId('chart-weekly-workouts')).toBeTruthy()
    await waitFor(() => expect(screen.getAllByText("Couldn't load your sets.").length).toBe(2))
    expect(onFailure).toHaveBeenCalledWith({ kind: 'offline' })
    spy.mockResolvedValue({ ok: true, data: [] })
    fireEvent.click(screen.getAllByRole('button', { name: 'Retry' })[0] as HTMLElement)
    await waitFor(() => expect(screen.queryByText("Couldn't load your sets.")).toBeNull())
  })
})

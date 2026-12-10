import { cleanup, fireEvent, render, screen, within } from '@testing-library/preact'
import { afterEach, describe, expect, it } from 'vitest'
import { bandsFor } from '../stats/bands'
import {
  effortPoints,
  exerciseProgress,
  hardSetsForWeek,
  type MuscleInfo,
  weeklyWorkouts,
} from '../stats/progress'
import type { SessionRow, SetRow } from '../types'
import { BandBars } from './BandBars'
import { BarChart, type BarDatum } from './BarChart'
import { LineChart, type LineDatum } from './LineChart'
import { E1rmChart, EffortChart, EmptyChart, HardSetsChart, WorkoutsPerWeekChart } from './panels'

afterEach(cleanup)

const bars = (n: number): BarDatum[] =>
  Array.from({ length: n }, (_, i) => ({
    key: `k${i}`,
    label: `L${i}`,
    detail: `Detail ${i}`,
    value: i,
    valueLabel: String(i),
    tone: 'series',
    solid: i % 2 === 0,
  }))

const barChart = (data: BarDatum[], extra = {}) => (
  <BarChart
    id="b"
    title="Bars"
    takeaway="A takeaway"
    summary="A summary"
    data={data}
    valueHead="Count"
    {...extra}
  />
)

describe('BarChart', () => {
  it('is an image with a title, a description and a data table nobody sees', () => {
    const { container } = render(barChart(bars(4), { target: { value: 3, label: 'Plan: 3' } }))
    const svg = screen.getByRole('img', { name: /Bars/ })
    expect(svg.querySelector('title')?.textContent).toBe('Bars')
    expect(svg.querySelector('desc')?.textContent).toBe('A summary')
    expect(screen.getByText('A takeaway')).toBeTruthy()
    const table = container.querySelector('table.sr-only') as HTMLElement
    expect(table).toBeTruthy()
    expect(within(table).getAllByRole('row')).toHaveLength(5)
    expect(within(table).getByText('Detail 3')).toBeTruthy()
    expect(svg.textContent).toContain('Plan: 3')
  })

  it('has one 44 px button per column and the plot scrolls instead of squeezing them', () => {
    const { container } = render(barChart(bars(30)))
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(30)
    for (const b of buttons) {
      expect((b as HTMLElement).style.width).toBe('44px')
      expect(b.className).toContain('min-h-11')
    }
    const svg = container.querySelector('svg[role="img"]') as SVGElement
    expect(svg.getAttribute('width')).toBe(String(30 * 44))
    expect(container.querySelector('.overflow-x-auto')).toBeTruthy()
  })

  it('tapping a column reads its sentence, tapping again clears it, arrows move', () => {
    render(barChart(bars(5)))
    const readout = screen.getByTestId('readout-b')
    expect(readout.textContent).toContain('Tap a column')
    const buttons = screen.getAllByRole('button')
    fireEvent.click(buttons[2] as HTMLElement)
    expect(readout.textContent).toBe('Detail 2')
    expect(buttons[2]?.getAttribute('aria-pressed')).toBe('true')
    fireEvent.keyDown(buttons[2] as HTMLElement, { key: 'ArrowRight' })
    expect(readout.textContent).toBe('Detail 3')
    fireEvent.keyDown(buttons[3] as HTMLElement, { key: 'ArrowLeft' })
    fireEvent.keyDown(buttons[2] as HTMLElement, { key: 'ArrowLeft' })
    expect(readout.textContent).toBe('Detail 1')
    fireEvent.click(screen.getAllByRole('button')[1] as HTMLElement)
    expect(readout.textContent).toContain('Tap a column')
  })

  it('only one column is a tab stop (the selected one, else the newest)', () => {
    render(barChart(bars(3)))
    expect(screen.getAllByRole('button').map((b) => b.tabIndex)).toEqual([-1, -1, 0])
    fireEvent.click(screen.getAllByRole('button')[0] as HTMLElement)
    expect(screen.getAllByRole('button').map((b) => b.tabIndex)).toEqual([0, -1, -1])
  })

  it('draws no data without breaking: no columns, one column, all zeros', () => {
    const { rerender, container } = render(barChart([]))
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(container.querySelector('svg[role="img"]')?.getAttribute('width')).toBe('44')
    rerender(barChart(bars(1)))
    expect(screen.getAllByRole('button')).toHaveLength(1)
    rerender(barChart(bars(3).map((d) => ({ ...d, value: 0, valueLabel: '0' }))))
    expect(container.querySelectorAll('rect.motion-chart-bar')).toHaveLength(0)
  })

  it('a solid bar met the goal, an outlined one did not, and a shaded column is named', () => {
    const data = bars(2).map((d, i) => ({
      ...d,
      value: 3,
      ...(i === 1 ? { shade: 'Deload' } : {}),
    }))
    const { container } = render(barChart(data))
    const rects = [...container.querySelectorAll('rect.motion-chart-bar')]
    expect(rects[0]?.getAttribute('fill-opacity')).toBe('1')
    expect(rects[1]?.getAttribute('fill-opacity')).toBe('0.25')
    expect(container.querySelector('svg[role="img"]')?.textContent).toContain('Deload')
  })

  it('animates bars with the motion class (transform and opacity only), which reduced motion switches off', () => {
    const { container } = render(barChart(bars(2)))
    expect(container.querySelectorAll('.motion-chart-bar').length).toBeGreaterThan(0)
    expect(container.querySelector('.motion-chart-fade')).toBeTruthy()
  })
})

const points = (values: (number | null)[]): LineDatum[] =>
  values.map((value, i) => ({ key: `p${i}`, label: `L${i}`, detail: `Point ${i}`, value }))

const lineChart = (data: LineDatum[], extra = {}) => (
  <LineChart
    id="l"
    title="Line"
    takeaway="Line takeaway"
    summary="Line summary"
    valueHead="Value"
    data={data}
    yDomain={[0, 10]}
    yTicks={[0, 5, 10].map((value) => ({ value, label: String(value) }))}
    {...extra}
  />
)

describe('LineChart', () => {
  it('draws a point per value and breaks the line at a gap', () => {
    const { container } = render(lineChart(points([1, 2, null, 4, 5, 6])))
    expect(container.querySelectorAll('circle')).toHaveLength(5)
    expect(container.querySelectorAll('polyline')).toHaveLength(2)
    const table = container.querySelector('table.sr-only') as HTMLElement
    expect(within(table).getByText('none')).toBeTruthy()
  })

  it('one point is a dot with no line; none is an empty plot', () => {
    const { container, rerender } = render(lineChart(points([3])))
    expect(container.querySelectorAll('circle')).toHaveLength(1)
    expect(container.querySelectorAll('polyline')).toHaveLength(0)
    rerender(lineChart([]))
    expect(container.querySelectorAll('circle')).toHaveLength(0)
  })

  it('writes the band labels inside the chart and the planned marks as short lines', () => {
    const data = points([4, 6]).map((d, i) => ({ ...d, reference: i === 0 ? 5 : null }))
    const { container } = render(
      lineChart(data, {
        bands: [{ from: 0, to: 2, label: 'Easy zone', tone: 'good' }],
        referenceHead: 'Planned',
      }),
    )
    expect(container.querySelector('svg[role="img"]')?.textContent).toContain('Easy zone')
    expect(container.querySelectorAll('line[stroke-linecap="round"]')).toHaveLength(1)
    expect(container.querySelector('table')?.textContent).toContain('Planned')
  })

  it('marks a personal record with a star and the words, not a colour', () => {
    const data = points([4, 6]).map((d, i) => ({ ...d, pr: i === 1 }))
    const { container } = render(lineChart(data))
    expect(container.querySelector('svg[role="img"]')?.textContent).toContain('★ PR')
  })

  it('labels every x tick at 12 px', () => {
    const { container } = render(lineChart(points([1, 2])))
    for (const t of container.querySelectorAll('svg text'))
      expect(Number(t.getAttribute('font-size'))).toBeGreaterThanOrEqual(12)
  })
})

describe('BandBars', () => {
  const rows = [
    {
      key: 'chest',
      label: 'Chest',
      value: 12,
      min: 10,
      max: 16,
      status: 'within' as const,
      detail: 'Chest: 12 hard sets',
    },
    {
      key: 'back',
      label: 'Back',
      value: 4,
      min: 10,
      max: 16,
      status: 'below' as const,
      detail: 'Back: 4 hard sets',
    },
    {
      key: 'abs',
      label: 'Abs',
      value: 20,
      min: 6,
      max: 16,
      status: 'above' as const,
      detail: 'Abs: 20 hard sets',
    },
  ]
  it('says each row in words as well as colour, and reads a row on tap', () => {
    const { container } = render(
      <BandBars
        id="h"
        title="Sets"
        takeaway="Takeaway"
        summary="Summary"
        rows={rows}
        statusWord={{ below: 'low', within: 'in range', above: 'high' }}
      />,
    )
    expect(screen.getByRole('img', { name: 'Summary' })).toBeTruthy()
    expect(screen.getByText('4 · low')).toBeTruthy()
    expect(screen.getByText('12 · in range')).toBeTruthy()
    expect(screen.getByText('20 · high')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Back: 4 hard sets' }))
    expect(screen.getByTestId('readout-h').textContent).toBe('Back: 4 hard sets')
    expect(
      within(container.querySelector('table.sr-only') as HTMLElement).getAllByRole('row'),
    ).toHaveLength(4)
    for (const b of screen.getAllByRole('button')) expect(b.className).toContain('min-h-11')
  })
})

const session = (id: number, day: string, extra: Partial<SessionRow> = {}): SessionRow => ({
  id,
  workout: 'Workout 1',
  day: 'Upper',
  duration_seconds: 3000,
  logged_at: `${day}T12:00:00Z`,
  effort: null,
  user_id: null,
  exercise_end_at: null,
  ...extra,
})
const set = (
  sessionId: number,
  key: string,
  index: number,
  weight: number,
  reps: number,
): SetRow => ({
  exercise_key: key,
  session_id: sessionId,
  set_index: index,
  weight_kg: weight,
  reps,
  rpe: null,
})

describe('the panels', () => {
  it('weekly workouts: the takeaway sentence and a bar per week', () => {
    const data = weeklyWorkouts(['2026-11-23', '2026-11-24', '2026-11-25'], 3, '2026-11-26')
    render(<WorkoutsPerWeekChart data={data} />)
    expect(screen.getByText('You trained 3 of 3 planned days this week')).toBeTruthy()
    expect(screen.getAllByRole('button')).toHaveLength(12)
    expect(screen.getByRole('img').textContent).toContain('Plan: 3')
  })

  it('effort: too few ratings say how many more unlock the chart; enough draw it with the coach bands', () => {
    const rated = (n: number) =>
      effortPoints(
        Array.from({ length: n }, (_, i) => session(i + 1, `2026-11-0${i + 1}`, { effort: 3 })),
      )
    const { rerender } = render(<EffortChart points={rated(1)} />)
    expect(
      screen.getByText(/Log 2 more rated workouts to see this chart \(1 of 3 so far\)/),
    ).toBeTruthy()
    expect(screen.queryByRole('img')).toBeNull()
    rerender(<EffortChart points={rated(4)} />)
    expect(screen.getByRole('img').textContent).toContain('Easy: coach adds sets')
    expect(screen.getByRole('img').textContent).toContain('Very hard: coach eases off')
    expect(screen.getByText(/averaged 3\.0 out of 5/)).toBeTruthy()
  })

  it('an empty chart names its question and what unlocks it', () => {
    render(<EmptyChart title="Question" text="Log 2 more workouts" />)
    expect(screen.getByRole('heading', { name: 'Question' })).toBeTruthy()
  })

  it('1RM: a picker of exercises, the takeaway and a star on a record', () => {
    const sessions = [session(1, '2026-11-02'), session(2, '2026-11-09'), session(3, '2026-11-16')]
    const sets = [
      set(1, 'bench', 1, 60, 5),
      set(2, 'bench', 1, 65, 5),
      set(3, 'bench', 1, 70, 5),
      set(3, 'row', 1, 40, 8),
    ]
    const progress = exerciseProgress(sets, sessions, new Map([['bench', 'Bench press']]))
    render(<E1rmChart exercises={progress} />)
    expect(
      screen.getByText(
        /Bench press: about 81\.7 kg for one rep, up 11\.7 kg since 2 Nov, with 2 personal records\./,
      ),
    ).toBeTruthy()
    expect(screen.getByRole('img').textContent).toContain('★ PR')
    fireEvent.change(screen.getByLabelText('Exercise'), { target: { value: 'row' } })
    expect(screen.getByText(/Row: about 50\.7 kg for one rep\. Log it once more/)).toBeTruthy()
  })

  it('hard sets: this week against the coach range, and Earlier moves a week back', () => {
    const today = '2026-11-26'
    const sessions = [session(1, '2026-11-24'), session(2, '2026-11-17')]
    const sets = [
      ...Array.from({ length: 12 }, (_, i) => set(1, 'bench', i + 1, 60, 8)),
      set(2, 'bench', 1, 60, 8),
    ]
    const muscles = new Map<string, MuscleInfo>([['bench', { primary: ['Chest'], secondary: [] }]])
    const bands = bandsFor({ experience: 'intermediate', goal: 'hypertrophy' })
    render(
      <HardSetsChart
        sets={sets}
        sessions={sessions}
        muscles={muscles}
        bands={bands}
        today={today}
      />,
    )
    expect(screen.getByText('12 · in range')).toBeTruthy()
    expect(screen.getByText(/below the weekly range so far this week/)).toBeTruthy()
    expect((screen.getByRole('button', { name: 'Later week' }) as HTMLButtonElement).disabled).toBe(
      true,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Earlier week' }))
    expect(screen.getByText('Week of 16 Nov')).toBeTruthy()
    expect(screen.getByText('1 · low')).toBeTruthy()
    expect(
      hardSetsForWeek(sets, sessions, muscles, bands, '2026-11-16', false).rows.find(
        (r) => r.group === 'Chest',
      )?.sets,
    ).toBe(1)
  })
})

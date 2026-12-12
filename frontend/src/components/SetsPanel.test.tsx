import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordNamesNow } from '../hooks/useRecords'
import { useSetsRow } from '../hooks/useSetsRow'
import { WeightUnitContext, type WeightUnitState } from '../hooks/useWeightUnit'
import { resetSheets } from '../sheets'
import type { Day, LastSets } from '../types'
import { recordsStore } from '../utils/recordsStore'
import { setsStore } from '../utils/setsStore'
import { DayCard } from './DayCard'
import { SheetHost } from './SheetHost'

const loadLastSets = vi.fn()
/** Earlier sets by exercise key, as the personal-record read (`recordsApi`) gets them. */
let earlier: Record<string, { weight_kg: string; reps: number }[]> = {}
/** A table read: runs the query on a chain that notes the exercise key, answers its earlier sets. */
let failReads = false
/** How many reads were answered. */
let reads = 0
const query = async (run: (c: unknown) => unknown) => {
  let key = ''
  const chain: Record<string, (...a: unknown[]) => unknown> = {}
  for (const m of ['from', 'select', 'gt', 'gte', 'lte', 'order', 'limit']) chain[m] = () => chain
  chain.eq = (_column, value) => {
    key = String(value)
    return chain
  }
  run(chain)
  reads += 1
  if (failReads) return { ok: false, error: { kind: 'offline' } }
  return { ok: true, data: earlier[key] ?? [] }
}
vi.mock('../data', () => ({
  data: {
    loadLastSets: (...a: unknown[]) => loadLastSets(...a),
    query: (run: (c: unknown) => unknown) => query(run),
  },
  newClientId: () => 'id',
}))
// The weight unit's server calls are not under test here.
vi.mock('../clientOps', () => ({ saveWeightUnit: vi.fn(), syncWeightUnit: vi.fn() }))

const day: Day = {
  title: 'Push day',
  exercises: [
    {
      id: 'bench-press',
      name: 'Bench',
      machine: 'Barbell + Adjustable Bench',
      prescription: '3 / 6 to 8',
      rest: '2m',
      sets: 3,
      rep_min: 6,
      rep_max: 8,
      rest_s: 120,
    },
    { id: 'ohp', name: 'Press', prescription: '2 / 10', rest: '60s', sets: 2, rest_s: 60 },
    {
      id: 'ab-wheel',
      name: 'Ab wheel',
      prescription: '3 / 12',
      rest: '30s',
      sets: 3,
      rest_s: 30,
      logging: 'reps',
    },
    {
      id: 'plank',
      name: 'Plank',
      prescription: '3 / 30 seconds',
      rest: '30s',
      sets: 3,
      rest_s: 30,
      logging: 'time',
    },
  ],
}

const lastBench: LastSets = {
  session_id: 4,
  logged_at: '2026-11-20T10:00:00Z',
  sets: [1, 2, 3].map((i) => ({
    exercise_key: 'bench-press',
    session_id: 4,
    set_index: i,
    weight_kg: 55 + i * 2.5,
    reps: 9 - i,
    rpe: null,
  })),
}

const onRestStart = vi.fn()
const onRestCancel = vi.fn()

const card = (activeDay: number | null = 0, d: Day = day) => (
  <>
    <DayCard
      day={d}
      dayIdx={0}
      activeDay={activeDay}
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
    />
    <SheetHost />
  </>
)

/** Open the card of an exercise (only one is open at a time), unless it is the open one. */
const openCard = (name: string): void => {
  const header = screen.getByRole('button', { name: new RegExp(`^${name}\\b`) })
  if (header.getAttribute('aria-expanded') === 'false') fireEvent.click(header)
}

/** The value pill of the exercise, opening its card first. */
const pill = async (name: string, value = ''): Promise<HTMLElement> => {
  openCard(name)
  return screen.findByRole('button', { name: new RegExp(`^Weight and reps for ${name}${value}`) })
}

/** The editor sheet of an exercise, opened from its pill. */
const openControls = async (name: string): Promise<HTMLElement> => {
  fireEvent.click(await pill(name))
  return screen.findByRole('region', { name: `Weight and reps for ${name}` })
}

beforeEach(() => {
  localStorage.clear()
  setsStore.reset()
  onRestStart.mockReset()
  onRestCancel.mockReset()
  loadLastSets.mockReset()
  loadLastSets.mockResolvedValue({ ok: true, data: { 'bench-press': lastBench } })
  earlier = {}
  failReads = false
  reads = 0
  recordsStore.clear()
})
afterEach(() => {
  cleanup()
  resetSheets()
})

/** Whether the card of an exercise is done (`data-done`). */
const done = (name: string): string | null =>
  screen.getByRole('group', { name }).getAttribute('data-done')

const value = (chip: HTMLElement): string | null | undefined => chip.firstElementChild?.textContent

const circle = (n: number, name = 'Bench'): HTMLElement =>
  screen.getByRole('button', {
    name: new RegExp(`^(Confirm set ${n} of \\d+|Set ${n} of \\d+|Undo set ${n}) for ${name}`),
  })

describe('the set line of an exercise', () => {
  it('has no circles, no chip and no Log sets text in the preview, before Start', () => {
    render(card(null))
    expect(screen.queryByRole('button', { name: /Confirm set|Weight and reps/ })).toBeNull()
    expect(document.body.textContent).not.toMatch(/Log sets|Hide sets/)
  })

  it('shows one circle per set and a pill at the suggested weight, and never says Log sets', async () => {
    render(card())
    // Last time 57.5 × 8, 60 × 7, 62.5 × 6: the heaviest is inside 6–8, so the weight stays at 62.5.
    await screen.findByRole('button', {
      name: /^Weight and reps for Bench: 62.5 kilograms, 8 reps/,
    })
    expect(screen.getByText('Same weight: aim for 8 reps')).toBeTruthy()
    expect(
      screen.getAllByRole('button', { name: /^(Confirm set|Set) \d of 3 for Bench/ }).length,
    ).toBe(3)
    // Only the open exercise shows its circles; opening another closes this one.
    expect(
      screen.queryByRole('button', { name: /^(Confirm set|Set) \d of 2 for Press/ }),
    ).toBeNull()
    openCard('Press')
    expect(
      screen.getAllByRole('button', { name: /^(Confirm set|Set) \d of 2 for Press/ }).length,
    ).toBe(2)
    expect(
      screen.queryByRole('button', { name: /^(Confirm set|Set) \d of 3 for Bench/ }),
    ).toBeNull()
    expect(document.body.textContent).toMatch(/62.5 kg × 8/)
    expect(document.body.textContent).not.toMatch(/Log sets|Hide sets/)
    expect(loadLastSets).toHaveBeenCalledWith(['bench-press', 'ohp', 'ab-wheel', 'plank'])
  })

  it('with no history the pill says Add kg and the reps start at the top of the target', async () => {
    loadLastSets.mockResolvedValue({ ok: false, error: { kind: 'offline' } })
    render(card())
    expect(
      await screen.findByRole('button', { name: /^Weight and reps for Bench: bodyweight, 8 reps/ }),
    ).toBeTruthy()
    expect(document.body.textContent).toMatch(/Add kg · 8 reps/)
  })

  it('one tap confirms the next set with the prefilled numbers and starts the rest', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench: 62.5/ })
    fireEvent.click(circle(1))
    expect(onRestStart).toHaveBeenCalledWith('120s', 'day-0-ex-0')
    expect(circle(1).getAttribute('aria-pressed')).toBe('true')
    expect(circle(1).getAttribute('aria-label')).toBe('Undo set 1 for Bench')
    expect(setsStore.get('day-0-ex-0')[0]).toEqual({ weight: 62.5, reps: 8, done: true })
    expect(done('Bench')).toBe('false')
  })

  it('changing the reps then tapping a circle affects only the sets not confirmed yet', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench: 62.5/ })
    fireEvent.click(circle(1))
    const panel = await openControls('Bench')
    fireEvent.click(within(panel).getByRole('button', { name: 'Decrease reps for Bench' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase weight for Bench' }))
    fireEvent.click(circle(2))
    const row = setsStore.get('day-0-ex-0')
    expect(row[0]).toEqual({ weight: 62.5, reps: 8, done: true })
    expect(row[1]).toEqual({ weight: 65, reps: 7, done: true })
    expect(circle(2).getAttribute('aria-label')).toBe('Undo set 2 for Bench')
  })

  it('the editor sheet is closed until the pill is tapped, with last time and the target', async () => {
    render(card())
    const chip = await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    expect(chip.getAttribute('aria-haspopup')).toBe('dialog')
    expect(screen.queryByRole('region', { name: 'Weight and reps for Bench' })).toBeNull()
    const panel = await openControls('Bench')
    await within(panel).findByText(
      /Target 6–8 reps · Last time: 57.5 kg × 8; 60 kg × 7; 62.5 kg × 6/,
    )
    within(panel).getByText('Suggested weight 62.5 kg · Same weight: aim for 8 reps')
  })

  it('first time: the panel says so and the weight field is empty with a kg placeholder', async () => {
    loadLastSets.mockResolvedValue({ ok: true, data: {} })
    render(card())
    const panel = await openControls('Bench')
    await within(panel).findByText(/First time: no history yet/)
    const weight = within(panel).getByRole('textbox', {
      name: 'Weight in kg for Bench',
    }) as HTMLInputElement
    expect(weight.value).toBe('')
    expect(weight.placeholder).toBe('kg')
  })

  it('confirming every set completes the exercise; undoing the latest set undoes it and cancels the rest', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    for (const n of [1, 2, 3]) fireEvent.click(circle(n))
    expect(done('Bench')).toBe('true')
    expect(onRestStart).toHaveBeenCalledTimes(3)
    // The card folds away and the next exercise opens; opening Bench again shows its circles.
    openCard('Bench')
    fireEvent.click(circle(3))
    expect(onRestCancel).toHaveBeenCalledWith('day-0-ex-0')
    expect(done('Bench')).toBe('false')
  })

  it('only the next circle can be confirmed: the later ones are aria-disabled, say what to do first and highlight the next one on a tap', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    expect(circle(1).getAttribute('aria-disabled')).toBeNull()
    expect(circle(1).getAttribute('aria-label')).toBe(
      'Confirm set 1 of 3 for Bench: 62.5 kilograms, 8 reps',
    )
    expect(circle(3).getAttribute('aria-disabled')).toBe('true')
    expect(circle(3).getAttribute('aria-label')).toBe('Set 3 of 3 for Bench, confirm set 1 first')
    expect(circle(3).tagName).toBe('BUTTON')
    expect((circle(3) as HTMLButtonElement).disabled).toBe(false)
    const ring = (n: number): boolean =>
      (circle(n).firstElementChild as HTMLElement).className.includes('border-text-primary')
    fireEvent.click(circle(3))
    expect(onRestStart).not.toHaveBeenCalled()
    expect(setsStore.get('day-0-ex-0').filter((e) => e?.done)).toHaveLength(0)
    expect(ring(1)).toBe(true)
    expect(ring(2)).toBe(false)
    expect(ring(3)).toBe(false)
    fireEvent.click(circle(1))
    expect(circle(2).getAttribute('aria-label')).toBe(
      'Confirm set 2 of 3 for Bench: 62.5 kilograms, 8 reps',
    )
    expect(circle(3).getAttribute('aria-label')).toBe('Set 3 of 3 for Bench, confirm set 2 first')
  })

  it('a confirmed circle says it undoes itself and the sets after it, shorter for the last one', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    fireEvent.click(circle(1))
    fireEvent.click(circle(2))
    expect(circle(1).getAttribute('aria-label')).toBe('Undo set 1 for Bench and the sets after it')
    expect(circle(2).getAttribute('aria-label')).toBe('Undo set 2 for Bench')
  })

  it('the highlight goes away by itself', async () => {
    vi.useFakeTimers()
    try {
      render(card())
      fireEvent.click(circle(3))
      expect((circle(1).firstElementChild as HTMLElement).className).toContain(
        'border-text-primary',
      )
      act(() => {
        vi.advanceTimersByTime(1000)
      })
      expect((circle(1).firstElementChild as HTMLElement).className).not.toContain(
        'motion-set-nudge',
      )
    } finally {
      vi.useRealTimers()
    }
  })

  it('a card that is not open has no circles and no pill to tap until it is opened', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    expect(screen.queryByRole('button', { name: /^Weight and reps for Press/ })).toBeNull()
    expect(setsStore.get('day-0-ex-1')).toEqual([])
    openCard('Press')
    expect(await screen.findByRole('button', { name: /^Weight and reps for Press/ })).toBeTruthy()
  })

  it('Edit a set: a confirmed set can be corrected with its own steppers', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    fireEvent.click(circle(1))
    const panel = await openControls('Bench')
    expect(
      within(panel).queryByRole('button', { name: 'Increase reps for Bench, set 1' }),
    ).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'Edit a set' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase reps for Bench, set 1' }))
    expect(setsStore.get('day-0-ex-0')[0]).toEqual({ weight: 62.5, reps: 9, done: true })
  })

  it('steppers move the weight by 2.5 and the reps by 1, with accessible names', async () => {
    loadLastSets.mockResolvedValue({ ok: true, data: {} })
    render(card())
    const panel = await openControls('Bench')
    const up = within(panel).getByRole('button', { name: 'Increase weight for Bench' })
    fireEvent.click(up)
    fireEvent.click(up)
    const weight = within(panel).getByRole('textbox', {
      name: 'Weight in kg for Bench',
    }) as HTMLInputElement
    expect(weight.value).toBe('5')
    fireEvent.click(within(panel).getByRole('button', { name: 'Decrease weight for Bench' }))
    expect(weight.value).toBe('2.5')
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase reps for Bench' }))
    const reps = within(panel).getByRole('textbox', { name: 'Reps for Bench' }) as HTMLInputElement
    expect(reps.value).toBe('9')
  })

  it('bounds: weight stops at 0 and 1000, reps at 0 and 100, typed values are clamped', async () => {
    loadLastSets.mockResolvedValue({ ok: true, data: {} })
    render(card())
    const panel = await openControls('Bench')
    expect(
      (
        within(panel).getByRole('button', {
          name: 'Decrease weight for Bench',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    const weight = within(panel).getByRole('textbox', {
      name: 'Weight in kg for Bench',
    }) as HTMLInputElement
    fireEvent.input(weight, { target: { value: '5000' } })
    expect(weight.value).toBe('1000')
    expect(
      (
        within(panel).getByRole('button', {
          name: 'Increase weight for Bench',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    const reps = within(panel).getByRole('textbox', { name: 'Reps for Bench' }) as HTMLInputElement
    fireEvent.input(reps, { target: { value: '400' } })
    expect(reps.value).toBe('100')
    fireEvent.input(weight, { target: { value: '62,5' } })
    expect(weight.value).toBe('62,5')
    fireEvent.blur(weight)
    expect(weight.value).toBe('62.5')
  })

  it('inputs are 16 px text fields with the right keyboard', async () => {
    render(card())
    const panel = await openControls('Bench')
    const weight = within(panel).getByRole('textbox', {
      name: 'Weight in kg for Bench',
    }) as HTMLInputElement
    const reps = within(panel).getByRole('textbox', { name: 'Reps for Bench' }) as HTMLInputElement
    expect(weight.getAttribute('inputmode')).toBe('decimal')
    expect(reps.getAttribute('inputmode')).toBe('numeric')
    expect(weight.className).toMatch(/text-input/)
  })

  it('the draft survives a reload and is cleared with the workout', async () => {
    loadLastSets.mockResolvedValue({ ok: true, data: {} })
    const first = render(card())
    const panel = await openControls('Bench')
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase weight for Bench' }))
    fireEvent.click(circle(1))
    const draft = JSON.parse(localStorage.getItem('workout_1::sets') ?? '{}')
    expect(draft['day-0-ex-0'][0]).toEqual({ weight: 2.5, reps: 8, done: true })
    expect(draft['day-0-ex-0::ctl'][0]).toMatchObject({ weight: 2.5, reps: 8 })
    first.unmount()
    setsStore.reset() // a new page load
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench: 2.5 kilograms, 8 reps/ })
    expect(circle(1).getAttribute('aria-pressed')).toBe('true')
    act(() => setsStore.clear('workout_1'))
    expect(localStorage.getItem('workout_1::sets')).toBeNull()
    expect(circle(1).getAttribute('aria-pressed')).toBe('false')
  })

  it('the editor stacks one large stepper per line, and the circles are 44 px hit areas that wrap', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench/ })
    for (const n of [1, 2, 3]) expect(circle(n).className).toMatch(/\bh-11\b.*\bw-11\b/)
    expect((circle(1).parentElement as HTMLElement).className).toMatch(/flex-wrap/)
    const panel = await openControls('Bench')
    const weight = within(panel).getByRole('textbox', { name: /^Weight in kg/ })
    const reps = within(panel).getByRole('textbox', { name: /^Reps/ })
    const grid = weight.closest('div.grid') as HTMLElement
    expect(grid.className).toMatch(/grid-cols-1/)
    for (const input of [weight, reps]) {
      expect(input.className).toMatch(/flex-1/)
      expect(input.className).toMatch(/min-w-0/)
      expect(input.className).toMatch(/min-h-14/)
    }
    expect(
      within(panel).getByRole('button', { name: 'Increase reps for Bench' }).className,
    ).toMatch(/min-h-14/)
  })
})

describe('exercises without weight', () => {
  it('a bodyweight exercise shows reps only: no weight stepper, a chip of reps, sets saved at 0 kg', async () => {
    render(card())
    const chip = await pill('Ab wheel', ': 12 reps$')
    expect(value(chip)).toBe('12 reps')
    expect(document.body.textContent).not.toMatch(/Add kg · 12 reps/)
    fireEvent.click(circle(1, 'Ab wheel'))
    expect(setsStore.get('day-0-ex-2')[0]).toEqual({ weight: 0, reps: 12, done: true })
    const panel = await openControls('Ab wheel')
    expect(within(panel).queryByRole('textbox', { name: /^Weight in kg/ })).toBeNull()
    expect(within(panel).getByRole('textbox', { name: 'Reps for Ab wheel' })).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase reps for Ab wheel' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }))
    fireEvent.click(circle(2, 'Ab wheel'))
    expect(setsStore.get('day-0-ex-2')[1]).toEqual({ weight: 0, reps: 13, done: true })
  })

  it('an exercise whose last sets were all at 0 kg is treated as weightless too', async () => {
    loadLastSets.mockResolvedValue({
      ok: true,
      data: {
        ohp: {
          session_id: 2,
          logged_at: '2026-11-20T10:00:00Z',
          sets: [1, 2].map((i) => ({
            exercise_key: 'ohp',
            session_id: 2,
            set_index: i,
            weight_kg: 0,
            reps: 10,
            rpe: null,
          })),
        },
      },
    })
    render(card())
    expect(await pill('Press', ': 10 reps$')).toBeTruthy()
  })

  it('a weighted exercise with no history keeps Add weight and still confirms sets at 0 kg', async () => {
    loadLastSets.mockResolvedValue({ ok: true, data: {} })
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench: bodyweight, 8 reps/ })
    fireEvent.click(circle(1))
    expect(setsStore.get('day-0-ex-0')[0]).toEqual({ weight: 0, reps: 8, done: true })
  })
})

describe('a timed hold', () => {
  it('has a seconds stepper (5 s), no weight, a chip in seconds and sets saved as seconds', async () => {
    render(card())
    const chip = await pill('Plank', ': 30 seconds$')
    expect(value(chip)).toBe('30 s')
    fireEvent.click(circle(1, 'Plank'))
    expect(setsStore.get('day-0-ex-3')[0]).toEqual({ weight: 0, reps: 0, seconds: 30, done: true })
    const panel = await openControls('Plank')
    expect(within(panel).queryByRole('textbox', { name: /^Weight in kg/ })).toBeNull()
    expect(within(panel).queryByRole('textbox', { name: /^Reps/ })).toBeNull()
    expect(
      within(panel).getByText('Target 30 s · First time: no history yet', { exact: false }),
    ).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase seconds for Plank' }))
    expect(
      (within(panel).getByRole('textbox', { name: 'Seconds for Plank' }) as HTMLInputElement).value,
    ).toBe('35')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }))
    fireEvent.click(circle(2, 'Plank'))
    expect(setsStore.get('day-0-ex-3')[1]).toEqual({ weight: 0, reps: 0, seconds: 35, done: true })
    expect(circle(2, 'Plank').textContent).toBe('35')
  })

  it('prefills from last time and writes it as "45 s, 40 s"', async () => {
    loadLastSets.mockResolvedValue({
      ok: true,
      data: {
        plank: {
          session_id: 3,
          logged_at: '2026-11-20T10:00:00Z',
          sets: [45, 40].map((s, i) => ({
            exercise_key: 'plank',
            session_id: 3,
            set_index: i + 1,
            weight_kg: 0,
            reps: null,
            seconds: s,
            rpe: null,
          })),
        },
      },
    })
    render(card())
    const panel = await openControls('Plank')
    await within(panel).findByText(/Last time: 45 s, 40 s/)
    expect(
      (within(panel).getByRole('textbox', { name: 'Seconds for Plank' }) as HTMLInputElement).value,
    ).toBe('45')
  })
})

describe('bodyweight with added weight', () => {
  it('Add weight inside the controls reveals the weight stepper and the chip shows it', async () => {
    render(card())
    const panel = await openControls('Ab wheel')
    expect(within(panel).queryByRole('textbox', { name: /^Weight in kg/ })).toBeNull()
    fireEvent.click(within(panel).getByRole('button', { name: 'Add weight' }))
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase weight for Ab wheel' }))
    expect(within(panel).getByRole('button', { name: 'Remove weight' })).toBeTruthy()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Done' }))
    fireEvent.click(circle(1, 'Ab wheel'))
    expect(setsStore.get('day-0-ex-2')[0]).toEqual({ weight: 2.5, reps: 12, done: true })
    expect(
      value(
        screen.getByRole('button', {
          name: /^Weight and reps for Ab wheel: 2.5 kilograms, 12 reps/,
        }),
      ),
    ).toBe('2.5 kg × 12')
  })
  it('last time with weights makes the exercise remember them: reps lines read "12, 10, 9 reps" without', async () => {
    loadLastSets.mockResolvedValue({
      ok: true,
      data: {
        'ab-wheel': {
          session_id: 3,
          logged_at: '2026-11-20T10:00:00Z',
          sets: [12, 10, 9].map((r, i) => ({
            exercise_key: 'ab-wheel',
            session_id: 3,
            set_index: i + 1,
            weight_kg: 0,
            reps: r,
            seconds: null,
            rpe: null,
          })),
        },
      },
    })
    render(card())
    const panel = await openControls('Ab wheel')
    await within(panel).findByText(/Last time: 12, 10, 9 reps/)
  })
})

describe('the sets store re-renders only the exercise that changed', () => {
  it('a change to one exercise does not render a subscriber of another', () => {
    setsStore.bind('workout_1')
    const rendersA = vi.fn()
    const rendersB = vi.fn()
    const Probe = ({ rowKey, spy }: { rowKey: string; spy: () => void }) => {
      const row = useSetsRow('workout_1', rowKey)
      spy()
      return <p data-testid={rowKey}>{row.length}</p>
    }
    render(
      <>
        <Probe rowKey="a" spy={rendersA} />
        <Probe rowKey="b" spy={rendersB} />
      </>,
    )
    const a0 = rendersA.mock.calls.length
    const b0 = rendersB.mock.calls.length
    act(() => setsStore.update('a', () => [{ weight: 1, reps: 1, done: false }]))
    expect(screen.getByTestId('a').textContent).toBe('1')
    expect(rendersA.mock.calls.length).toBe(a0 + 1)
    expect(rendersB.mock.calls.length).toBe(b0)
  })
})

describe('in pounds', () => {
  it('the pill, last time and the stepper show lb, and a weight typed in lb is kept in kg', async () => {
    const lb: WeightUnitState = { unit: 'lb', setUnit: () => Promise.resolve(true) }
    render(<WeightUnitContext.Provider value={lb}>{card()}</WeightUnitContext.Provider>)
    const chip = await pill('Bench', ': 137.8 pounds, 8 reps')
    expect(value(chip)).toBe('137.8 lb × 8')
    const panel = await openControls('Bench')
    expect(panel.textContent).toMatch(/Last time: 126.8 lb × 8; 132.3 lb × 7; 137.8 lb × 6/)
    const weight = within(panel).getByRole('textbox', {
      name: 'Weight in lb for Bench',
    }) as HTMLInputElement
    fireEvent.input(weight, { target: { value: '135' } })
    fireEvent.blur(weight)
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase weight for Bench' }))
    expect(weight.value).toBe('140')
    fireEvent.click(circle(1))
    expect(setsStore.get('day-0-ex-0')[0]).toEqual({ weight: 63.5, reps: 8, done: true })
    expect(value(chip)).toBe('140 lb × 8')
  })

  it('the plates per side are in lb, and a weight they cannot make says the closest load', async () => {
    const lb: WeightUnitState = { unit: 'lb', setUnit: () => Promise.resolve(true) }
    render(<WeightUnitContext.Provider value={lb}>{card()}</WeightUnitContext.Provider>)
    const panel = await openControls('Bench')
    // 62.5 kg is 137.8 lb: between 135 and 140, nearer 140.
    expect(within(panel).getByText('Closest: 140 lb · per side: 45 + 2.5 lb')).toBeTruthy()
    const weight = within(panel).getByRole('textbox', { name: 'Weight in lb for Bench' })
    fireEvent.input(weight, { target: { value: '225' } })
    expect(within(panel).getByText('Per side: 45 + 45 lb · bar 45 lb')).toBeTruthy()
  })
})

describe('the plate calculator', () => {
  it('shows the plates per side for the weight on the steppers of a barbell exercise', async () => {
    render(card())
    const panel = await openControls('Bench')
    expect(within(panel).getByText('Per side: 20 + 1.25 kg · bar 20 kg')).toBeTruthy()
    fireEvent.click(within(panel).getByRole('button', { name: 'Increase weight for Bench' }))
    expect(within(panel).getByText('Per side: 20 + 2.5 kg · bar 20 kg')).toBeTruthy()
    const weight = within(panel).getByRole('textbox', { name: 'Weight in kg for Bench' })
    fireEvent.input(weight, { target: { value: '15' } })
    expect(within(panel).getByText('Lighter than the bar (20 kg)')).toBeTruthy()
  })

  it('is not shown for an exercise without a barbell', async () => {
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench: 62.5/ })
    const panel = await openControls('Press')
    expect(panel.querySelector('[data-plates]')).toBeNull()
  })
})

describe('a personal record', () => {
  it('marks the row once a confirmed set beats every earlier workout, and names it for the summary', async () => {
    // Earlier best: 62.5 kg × 6 is about 75 kg for one rep. Press has no counted set yet: its baseline.
    earlier = { 'bench-press': [{ weight_kg: '62.5', reps: 6 }] }
    render(card())
    await screen.findByRole('button', { name: /^Weight and reps for Bench: 62.5/ })
    fireEvent.click(circle(1))
    // 62.5 kg × 8 is about 79.2 kg for one rep.
    const pr = await within(screen.getByRole('group', { name: 'Bench' })).findByRole('img', {
      name: /^New personal record/,
    })
    expect(pr.getAttribute('aria-label')).toBe('New personal record: about 79.2 kg for one rep')
    expect(pr.textContent).toBe('★ PR')
    const row = (i: number) => setsStore.get(`day-0-ex-${i}`)
    expect(
      recordNamesNow('workout_1', [
        { key: 'bench-press', name: 'Bench', row: row(0) },
        { key: 'ohp', name: 'Press', row: row(1) },
      ]),
    ).toEqual(['Bench'])
  })

  it('marks nothing on a swapped slot whose earlier best could not be read', async () => {
    earlier = { 'bench-press': [{ weight_kg: '62.5', reps: 6 }] }
    const incline = lastBench.sets.map((s) => ({ ...s, exercise_key: 'incline-bench' }))
    loadLastSets.mockResolvedValue({
      ok: true,
      data: { 'bench-press': lastBench, 'incline-bench': { ...lastBench, sets: incline } },
    })
    const { rerender } = render(card())
    await vi.waitFor(() => expect(reads).toBe(4))
    // The slot is swapped to another exercise, and its read fails (no connection).
    failReads = true
    const swapped: Day = {
      ...day,
      exercises: [
        { ...day.exercises[0], id: 'incline-bench', name: 'Incline' },
        ...day.exercises.slice(1),
      ] as Day['exercises'],
    }
    rerender(card(0, swapped))
    await screen.findByRole('button', { name: /^Weight and reps for Incline: 62.5/ })
    await vi.waitFor(() => expect(reads).toBe(8))
    fireEvent.click(circle(1, 'Incline'))
    await act(async () => {})
    expect(setsStore.get('day-0-ex-0')[0]).toMatchObject({ weight: 62.5, reps: 8, done: true })
    expect(
      within(screen.getByRole('group', { name: 'Incline' })).queryByRole('img', {
        name: /^New personal record/,
      }),
    ).toBeNull()
  })
})

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/preact'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Result } from '../data'
import type { Exclusion, Outcome } from '../exerciseApi'
import { exerciseApi } from '../exerciseApi'
import type { Exercise } from '../types'
import {
  ExcludedExercises,
  type ExerciseOptionsProps,
  ExerciseOptionsSheet,
} from './ExerciseOptionsSheet'

const option = (id: string, name: string, muscles: string[] = ['Chest']): Exercise => ({
  id,
  name,
  prescription: '4 / 6 to 8',
  rest: '120s',
  machine: 'Dumbbells + Bench',
  muscle_groups: muscles,
  day_index: 0,
  slot_index: 1,
})

const exercise = (patch: Partial<Exercise> = {}): Exercise => ({
  id: 'bench',
  name: 'Flat Bench Press',
  prescription: '4 / 6 to 8',
  rest: '120s',
  day_index: 0,
  slot_index: 1,
  swapOptions: [
    { ...option('db-bench', 'Dumbbell Bench Press', ['Chest', 'Triceps']), match: 'movement' },
    { ...option('machine-press', 'Machine Chest Press'), match: 'movement' },
    { ...option('dip', 'Parallel Bar Dip'), match: 'muscle' },
  ],
  ...patch,
})

const done = <T extends object>(extra: T = {} as T): Result<Outcome<T>> => ({
  ok: true,
  data: { done: true, ...extra },
})

let props: ExerciseOptionsProps
const open = (patch: Partial<ExerciseOptionsProps> = {}) => {
  props = {
    exercise: exercise(),
    blockId: 9,
    dayIds: ['squat', 'bench'],
    swapLocked: null,
    onChanged: vi.fn(),
    onFailure: vi.fn(() => false),
    onNotice: vi.fn(),
    onClose: vi.fn(),
    ...patch,
  }
  return render(<ExerciseOptionsSheet {...props} />)
}

const exclusions = (rows: Partial<Exclusion>[] = []) =>
  vi.spyOn(exerciseApi, 'loadExclusions').mockResolvedValue({
    ok: true,
    data: rows.map((r) => ({
      exercise_id: 'x',
      exercise_name: 'X',
      reason: 'asked' as const,
      created_at: '2026-11-01T00:00:00.000Z',
      ...r,
    })),
  })

beforeEach(() => {
  exclusions()
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ExerciseOptionsSheet: swap', () => {
  it('lists one card per option with why it is offered, its equipment, sets x reps and muscles', async () => {
    open()
    const cards = await screen.findAllByRole('button', { name: /Press|Dip/ })
    expect(cards.map((c) => c.textContent)).toEqual([
      expect.stringContaining('Dumbbell Bench Press'),
      expect.stringContaining('Machine Chest Press'),
      expect.stringContaining('Parallel Bar Dip'),
    ])
    expect(cards[0]?.textContent).toContain('Same movement')
    expect(cards[1]?.textContent).toContain('Same movement')
    expect(cards[2]?.textContent).toContain('Same muscles')
    expect(cards[0]?.textContent).toContain('Dumbbells + Bench · 4 × 6–8')
    expect(cards[0]?.textContent).toContain('Triceps')
    expect(document.body.textContent).not.toContain('Closest match')
  })

  it('an option saved without a reason shows no label', async () => {
    open({ exercise: exercise({ swapOptions: [option('db-bench', 'Dumbbell Bench Press')] }) })
    const card = await screen.findByRole('button', { name: /Dumbbell Bench Press/ })
    expect(card.textContent).not.toMatch(/Same (movement|muscles)/)
  })

  it('the header reads Feedback above the exercise name, and no text says Options', async () => {
    open()
    const heading = await screen.findByRole('heading', { level: 2, name: 'Flat Bench Press' })
    expect(heading.previousElementSibling?.textContent).toBe('Feedback')
    expect(document.body.textContent).not.toMatch(/\bOptions\b/)
  })

  it('picking an option swaps the slot, closes the sheet, reloads the plan and offers Undo in a toast', async () => {
    const swap = vi.spyOn(exerciseApi, 'swapExercise').mockResolvedValue(done())
    const unswap = vi.spyOn(exerciseApi, 'unswapExercise').mockResolvedValue(done())
    open()
    fireEvent.click(await screen.findByRole('button', { name: /Machine Chest Press/ }))
    await waitFor(() => expect(props.onClose).toHaveBeenCalled())
    expect(swap).toHaveBeenCalledWith({ block_id: 9, day_index: 0, slot_index: 1 }, 'machine-press')
    expect(props.onChanged).toHaveBeenCalledTimes(1)
    expect(props.onNotice).toHaveBeenCalledWith(
      'Swapped for Machine Chest Press',
      expect.any(Function),
    )
    const undo = vi.mocked(props.onNotice).mock.calls[0]?.[1]
    undo?.()
    await waitFor(() => expect(props.onChanged).toHaveBeenCalledTimes(2))
    expect(unswap).toHaveBeenCalledWith({ block_id: 9, day_index: 0, slot_index: 1 })
  })

  it('an excluded option and one already on the day are hidden', async () => {
    exclusions([{ exercise_id: 'dip' }])
    open({ dayIds: ['bench', 'machine-press'] })
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: /Parallel Bar Dip/ })).toBeNull(),
    )
    expect(screen.queryByRole('button', { name: /Machine Chest Press/ })).toBeNull()
    expect(screen.getByRole('button', { name: /Dumbbell Bench Press/ })).toBeTruthy()
  })

  it('with state in the workout in progress, Swap is disabled and says why', async () => {
    open({ swapLocked: 'You have confirmed a set of this exercise. Undo it to swap.' })
    expect(await screen.findByText(/Undo it to swap/)).toBeTruthy()
    for (const card of screen.getAllByRole('button', { name: /Press|Dip/ }))
      expect((card as HTMLButtonElement).disabled).toBe(true)
  })

  it('a block not yet given alternatives says they are not ready, and promises no date', async () => {
    const { swapOptions: _, ...old } = exercise()
    open({ exercise: old })
    expect(await screen.findByText("Alternatives aren't ready for this block yet.")).toBeTruthy()
    cleanup()
    open({ blockId: undefined })
    expect(await screen.findByText("Alternatives aren't ready for this block yet.")).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/next block\./)
  })

  it('a slot with no option left says nothing else fits, without blaming equipment', async () => {
    open({ exercise: exercise({ swapOptions: [] }) })
    expect(await screen.findByText('Nothing else fits this slot right now.')).toBeTruthy()
    expect(document.body.textContent).not.toMatch(/equipment/)
  })

  it('a swapped exercise shows what it replaced, and Undo swap ends the swap', async () => {
    const unswap = vi.spyOn(exerciseApi, 'unswapExercise').mockResolvedValue(done())
    open({
      exercise: exercise({
        id: 'db-bench',
        swappedFrom: { id: 'bench', name: 'Flat Bench Press' },
      }),
    })
    expect(screen.getByText('Swapped from Flat Bench Press')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Undo swap' }))
    await waitFor(() => expect(props.onChanged).toHaveBeenCalled())
    expect(unswap).toHaveBeenCalled()
    expect(props.onClose).toHaveBeenCalled()
  })

  it('an undo refused because the saved exercise is on another slot says so and keeps the sheet', async () => {
    vi.spyOn(exerciseApi, 'unswapExercise').mockResolvedValue({
      ok: true,
      data: { done: false, reason: 'already_on_day' },
    })
    open({
      exercise: exercise({
        id: 'db-bench',
        swappedFrom: { id: 'bench', name: 'Flat Bench Press' },
      }),
    })
    fireEvent.click(screen.getByRole('button', { name: 'Undo swap' }))
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      "Couldn't undo the swap: Flat Bench Press is already in this workout.",
    )
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onChanged).not.toHaveBeenCalled()
  })

  it('the Undo of the toast says so too when the undo is refused', async () => {
    vi.spyOn(exerciseApi, 'swapExercise').mockResolvedValue(done())
    vi.spyOn(exerciseApi, 'unswapExercise').mockResolvedValue({
      ok: true,
      data: { done: false, reason: 'already_on_day' },
    })
    open()
    fireEvent.click(await screen.findByRole('button', { name: /Machine Chest Press/ }))
    await waitFor(() => expect(props.onNotice).toHaveBeenCalledTimes(1))
    vi.mocked(props.onNotice).mock.calls[0]?.[1]?.()
    await waitFor(() =>
      expect(props.onNotice).toHaveBeenLastCalledWith(
        "Couldn't undo the swap: Flat Bench Press is already in this workout.",
      ),
    )
  })

  it('a failed exclusions read goes through handleFailure first', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(exerciseApi, 'loadExclusions').mockResolvedValue({
      ok: false,
      error: { kind: 'signed_out' },
    })
    open({ onFailure: vi.fn(() => true) })
    await waitFor(() => expect(props.onFailure).toHaveBeenCalledWith({ kind: 'signed_out' }))
    expect(warn).not.toHaveBeenCalled()
  })

  it('a refused swap changes nothing but a message; stale_block also reloads the plan', async () => {
    vi.spyOn(exerciseApi, 'swapExercise').mockResolvedValue({
      ok: true,
      data: { done: false, reason: 'stale_block' },
    })
    open()
    fireEvent.click(await screen.findByRole('button', { name: /Machine Chest Press/ }))
    expect(await screen.findByRole('alert')).toHaveProperty(
      'textContent',
      'Your plan has changed. Loading the new one.',
    )
    expect(props.onChanged).toHaveBeenCalledTimes(1)
    expect(props.onClose).not.toHaveBeenCalled()
    expect(props.onNotice).not.toHaveBeenCalled()
  })

  it('a failed call goes through handleFailure; offline shows a message and nothing else changes', async () => {
    vi.spyOn(exerciseApi, 'swapExercise').mockResolvedValue({
      ok: false,
      error: { kind: 'offline' },
    })
    open()
    fireEvent.click(await screen.findByRole('button', { name: /Machine Chest Press/ }))
    expect(await screen.findByText('No connection. Nothing changed.')).toBeTruthy()
    expect(props.onFailure).toHaveBeenCalledWith({ kind: 'offline' })
    expect(props.onChanged).not.toHaveBeenCalled()
    expect(props.onClose).not.toHaveBeenCalled()
  })

  it('a failure the app handled (signed out) shows no message of its own', async () => {
    vi.spyOn(exerciseApi, 'swapExercise').mockResolvedValue({
      ok: false,
      error: { kind: 'signed_out' },
    })
    open({ onFailure: vi.fn(() => true) })
    fireEvent.click(await screen.findByRole('button', { name: /Machine Chest Press/ }))
    await waitFor(() => expect(props.onFailure).toHaveBeenCalled())
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('ExerciseOptionsSheet: rate', () => {
  it('a rating saves on the tap, then the chips and the note appear', async () => {
    const rate = vi.spyOn(exerciseApi, 'rateExercise').mockResolvedValue(done({ excluded: false }))
    open()
    expect(screen.queryByRole('button', { name: 'Too hard' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Not for me' }))
    expect(rate).toHaveBeenCalledWith('bench', -1, [], null)
    expect(await screen.findByText('Saved.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Too hard' }))
    expect(rate).toHaveBeenLastCalledWith('bench', -1, ['too_hard'], null)
    fireEvent.input(screen.getByLabelText('Note for your coach (optional)'), {
      target: { value: 'Grip hurts my wrist' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Save note' }))
    expect(rate).toHaveBeenLastCalledWith('bench', -1, ['too_hard'], 'Grip hurts my wrist')
    expect(await screen.findByText('Note saved.')).toBeTruthy()
  })

  it('hurts says the exercise is left out from the next block and offers Swap now', async () => {
    vi.spyOn(exerciseApi, 'rateExercise').mockResolvedValue(done({ excluded: true }))
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Not for me' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hurts' }))
    expect(
      await screen.findByText(/Flat Bench Press is left out from your next block\./),
    ).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Swap now' })).toBeTruthy()
  })

  it('hurts with no option says there is nothing to swap to', async () => {
    vi.spyOn(exerciseApi, 'rateExercise').mockResolvedValue(done({ excluded: true }))
    open({ exercise: exercise({ swapOptions: [] }) })
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hurts' }))
    expect(
      await screen.findByText(/There is no other exercise to swap to in this block\./),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Swap now' })).toBeNull()
  })

  it('hurts while the swap is locked says why, not that there is no alternative', async () => {
    vi.spyOn(exerciseApi, 'rateExercise').mockResolvedValue(done({ excluded: true }))
    open({ swapLocked: 'You have started this exercise. Undo its sets to swap it.' })
    fireEvent.click(screen.getByRole('button', { name: 'Not for me' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Hurts' }))
    const panel = await screen.findByText(/Flat Bench Press is left out from your next block\./)
    expect(panel.textContent).toContain('Undo its sets to swap it.')
    expect(panel.textContent).not.toContain('There is no other exercise')
    expect(screen.queryByRole('button', { name: 'Swap now' })).toBeNull()
  })

  it('a failed rating goes back to what was shown and says it could not save', async () => {
    const rate = vi
      .spyOn(exerciseApi, 'rateExercise')
      .mockResolvedValueOnce(done({ excluded: false }))
      .mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
      .mockResolvedValueOnce({ ok: false, error: { kind: 'error', message: 'x' } })
    open()
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    // A second rating fails: the pressed button goes back to OK.
    fireEvent.click(screen.getByRole('button', { name: 'Good' }))
    expect(await screen.findByText("Couldn't save. Try again.")).toBeTruthy()
    expect(screen.getByRole('button', { name: 'OK' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'Good' }).getAttribute('aria-pressed')).toBe('false')
    expect(props.onFailure).toHaveBeenCalledWith({ kind: 'offline' })
    // A chip that fails is unselected again.
    fireEvent.click(screen.getByRole('button', { name: 'Too hard' }))
    await waitFor(() => expect(rate).toHaveBeenCalledTimes(3))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Too hard' }).getAttribute('aria-pressed')).toBe(
        'false',
      ),
    )
    expect(screen.getByText("Couldn't save. Try again.")).toBeTruthy()
  })
})

describe('ExerciseOptionsSheet: an exercise saved without an id (a block from before ids)', () => {
  const NOT_UPDATED = 'You can rate this or leave it out once your plan gets its daily update.'
  const legacy = (name: string): Exercise => ({ name, prescription: '4 / 8', rest: '90s' })

  it('Rate and Never again use the id the name maps to', async () => {
    const rate = vi.spyOn(exerciseApi, 'rateExercise').mockResolvedValue(done({ excluded: false }))
    const exclude = vi.spyOn(exerciseApi, 'excludeExercise').mockResolvedValue(done())
    open({ exercise: legacy('Flat Barbell Bench Press'), blockId: undefined, dayIds: [] })
    const good = screen.getByRole('button', { name: 'Good' }) as HTMLButtonElement
    await waitFor(() => expect(good.disabled).toBe(false))
    fireEvent.click(good)
    await waitFor(() => expect(rate).toHaveBeenCalledWith('flat-barbell-bench-press', 1, [], null))
    expect(await screen.findByText('Saved.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Never again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out from my next block' }))
    await waitFor(() => expect(exclude).toHaveBeenCalledWith('flat-barbell-bench-press'))
  })

  it('a server that does not know it yet (before enrichment) says when it opens, neutrally, and keeps the choice', async () => {
    vi.spyOn(exerciseApi, 'rateExercise').mockResolvedValue({
      ok: true,
      data: { done: false, reason: 'unknown_exercise' },
    })
    vi.spyOn(exerciseApi, 'excludeExercise').mockResolvedValue({
      ok: true,
      data: { done: false, reason: 'unknown_exercise' },
    })
    open({ exercise: legacy('Flat Barbell Bench Press'), blockId: undefined, dayIds: [] })
    const good = screen.getByRole('button', { name: 'Good' }) as HTMLButtonElement
    await waitFor(() => expect(good.disabled).toBe(false))
    fireEvent.click(good)
    const line = await screen.findByText(NOT_UPDATED)
    expect(line.getAttribute('role')).toBe('status')
    expect(line.className).not.toMatch(/danger/)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(good.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('group')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Never again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out from my next block' }))
    await waitFor(() => expect(screen.getAllByText(NOT_UPDATED).length).toBe(2))
    expect(screen.queryByText(/Left out from your next block/)).toBeNull()
  })

  it('a name the map does not know: Rate and Never again are disabled and one line says why', async () => {
    const rate = vi.spyOn(exerciseApi, 'rateExercise')
    open({ exercise: legacy('Mystery Move'), blockId: undefined, dayIds: [] })
    expect(
      await screen.findByText(
        "This exercise isn't in the coach's list, so it can't be rated or left out.",
      ),
    ).toBeTruthy()
    for (const name of ['Good', 'OK', 'Not for me', 'Never again'])
      expect((screen.getByRole('button', { name }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Good' }))
    expect(rate).not.toHaveBeenCalled()
  })

  it('a name the map does not know in an enriched block: the swap section gives the same reason', async () => {
    open({
      exercise: { ...legacy('Mystery Move'), day_index: 0, slot_index: 0, swapOptions: [] },
      dayIds: [],
    })
    expect(
      await screen.findByText(
        "This exercise isn't in the coach's list, so it has no alternatives.",
      ),
    ).toBeTruthy()
    expect(screen.queryByText('Nothing else fits this slot right now.')).toBeNull()
  })

  it('the rating and Never again buttons use full-contrast text and borders, never a dimmed one', () => {
    open()
    for (const name of ['Good', 'OK', 'Not for me']) {
      const cls = screen.getByRole('button', { name }).className
      expect(cls).toContain('text-text-primary')
      expect(cls).toContain('border-text-muted')
      expect(cls).not.toMatch(/(^|\s)(opacity-|text-text-secondary)/)
    }
    const never = screen.getByRole('button', { name: 'Never again' }).className
    expect(never).toContain('text-danger-soft')
    expect(never).toContain('border-danger')
    expect(never).not.toMatch(/(^|\s)opacity-/)
  })
})

describe('ExerciseOptionsSheet: never again', () => {
  it('asks inline, says it applies from the next block, and Swap it now is the primary action', async () => {
    const exclude = vi.spyOn(exerciseApi, 'excludeExercise').mockResolvedValue(done())
    open()
    fireEvent.click(screen.getByRole('button', { name: 'Never again' }))
    expect(screen.getByText(/will be left out from your next block/)).toBeTruthy()
    const buttons = screen.getAllByRole('button').map((b) => b.textContent)
    expect(buttons.indexOf('Swap it now')).toBeLessThan(
      buttons.indexOf('Leave it out from my next block'),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Swap it now' }))
    expect(exclude).toHaveBeenCalledWith('bench')
    expect(await screen.findByText(/Left out from your next block/)).toBeTruthy()
    expect(document.activeElement?.id).toBe('options-swap')
  })

  it('without an option to swap to, the confirmation leaves it out only; Cancel closes it', async () => {
    vi.spyOn(exerciseApi, 'excludeExercise').mockResolvedValue(done())
    open({ exercise: exercise({ swapOptions: [] }) })
    fireEvent.click(screen.getByRole('button', { name: 'Never again' }))
    expect(screen.queryByRole('button', { name: 'Swap it now' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(screen.getByRole('button', { name: 'Never again' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Never again' }))
    fireEvent.click(screen.getByRole('button', { name: 'Leave it out from my next block' }))
    expect(await screen.findByText(/Left out from your next block/)).toBeTruthy()
  })

  it('while the swap is locked, the confirmation gives the lock as the reason', async () => {
    open({ swapLocked: 'You have started this exercise. Undo its sets to swap it.' })
    fireEvent.click(screen.getByRole('button', { name: 'Never again' }))
    const text = screen.getByText(/will be left out from your next block/).textContent
    expect(text).toContain('Undo its sets to swap it.')
    expect(text).not.toContain('There is no other exercise')
    expect(screen.queryByRole('button', { name: 'Swap it now' })).toBeNull()
  })

  it('an exercise already excluded says so instead of offering Never again', async () => {
    exclusions([{ exercise_id: 'bench' }])
    open()
    expect(await screen.findByText(/Left out from your next block/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Never again' })).toBeNull()
  })
})

describe('ExcludedExercises (Settings)', () => {
  const showList = (onFailure = vi.fn(() => false)) => {
    const onClose = vi.fn()
    render(<ExcludedExercises onFailure={onFailure} onClose={onClose} />)
    return { onFailure, onClose }
  }

  it('says so when nothing is excluded', async () => {
    showList()
    expect(await screen.findByText(/No excluded exercises/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^Restore/ })).toBeNull()
  })

  it('lists each by its stored name with why, and Restore takes it off the list', async () => {
    exclusions([
      { exercise_id: 'bench', exercise_name: 'Flat Bench Press', reason: 'hurts' },
      { exercise_id: 'dip', exercise_name: 'Parallel Bar Dip' },
    ])
    const include = vi.spyOn(exerciseApi, 'includeExercise').mockResolvedValue(done())
    showList()
    expect(await screen.findByText('Flat Bench Press')).toBeTruthy()
    expect(screen.getByText('You said it hurts')).toBeTruthy()
    expect(screen.getByText('You chose Never again')).toBeTruthy()
    const restore = screen.getByRole('button', { name: 'Restore Flat Bench Press' })
    expect(restore.className).toContain('min-h-11')
    fireEvent.click(restore)
    expect(include).toHaveBeenCalledWith('bench')
    expect(await screen.findByText(/Flat Bench Press can come back/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Restore Flat Bench Press' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Restore Parallel Bar Dip' })).toBeTruthy()
  })

  it('a failed Restore goes through handleFailure and keeps the row', async () => {
    exclusions([{ exercise_id: 'dip', exercise_name: 'Parallel Bar Dip' }])
    vi.spyOn(exerciseApi, 'includeExercise').mockResolvedValue({
      ok: false,
      error: { kind: 'offline' },
    })
    const { onFailure } = showList()
    fireEvent.click(await screen.findByRole('button', { name: 'Restore Parallel Bar Dip' }))
    expect(await screen.findByText('No connection. Nothing changed.')).toBeTruthy()
    expect(onFailure).toHaveBeenCalledWith({ kind: 'offline' })
    expect(screen.getByRole('button', { name: 'Restore Parallel Bar Dip' })).toBeTruthy()
  })

  it('a failed load offers Try again, which loads once more', async () => {
    const load = vi
      .spyOn(exerciseApi, 'loadExclusions')
      .mockResolvedValueOnce({ ok: false, error: { kind: 'offline' } })
      .mockResolvedValueOnce({ ok: true, data: [] })
    showList()
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }))
    expect(await screen.findByText(/No excluded exercises/)).toBeTruthy()
    expect(load).toHaveBeenCalledTimes(2)
  })
})

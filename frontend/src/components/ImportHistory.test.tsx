// Settings, "Import workouts": a file, its preview in words, the import through `import_sessions`, the result.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ImportHistory } from './ImportHistory'

const rpc = vi.fn()
vi.mock('../data', () => ({ data: { rpc: (...a: unknown[]) => rpc(...a) } }))

const STRONG = [
  'Date,Workout Name,Duration,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,Notes,Workout Notes,RPE',
  '2024-03-01 08:00:00,Pull,1h,Pull Up,1,0,8,0,0,,,',
  '2024-03-01 08:00:00,Pull,1h,Romanian Deadlift (Barbell),1,100,8,0,0,,,',
  '2024-03-03 08:00:00,Pull,1h,Bench Press (Barbell),1,60,8,0,0,,,',
  '2024-03-05 08:00:00,Pull,1h,Pull Up,1,0,9,0,0,,,',
].join('\n')

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

const choose = async (content: string, name = 'strong.csv'): Promise<void> => {
  const file = new File([content], name, { type: 'text/csv' })
  fireEvent.change(screen.getByLabelText('CSV file'), { target: { files: [file] } })
  await flush()
}

const chooseUnit = async (unit: 'kg' | 'lb'): Promise<void> => {
  fireEvent.change(screen.getByLabelText('Weights in this file are in'), {
    target: { value: unit },
  })
  await flush()
}

beforeEach(() => rpc.mockReset())
afterEach(cleanup)

it('previews the file in words, imports it once, says what was added, and reads the history again', async () => {
  const onImported = vi.fn()
  const onFailure = vi.fn()
  rpc.mockResolvedValue({ ok: true, data: { ok: true, created: 2, existing: 0 } })
  render(<ImportHistory onFailure={onFailure} onImported={onImported} onClose={() => {}} />)
  await choose(STRONG)
  expect(screen.getByText('2 workouts, 3 sets to import.')).toBeTruthy()
  expect(
    screen.getByText(
      /1 exercise not recognised, so their 1 set will be left out: Bench Press \(Barbell\)/,
    ),
  ).toBeTruthy()
  // Strong does not record its unit: nothing is preselected and Import waits for a choice
  const importButton = screen.getByRole('button', {
    name: 'Import 2 workouts',
  }) as HTMLButtonElement
  expect(importButton.disabled).toBe(true)
  expect(screen.getByText(/This file does not record its unit/)).toBeTruthy()
  fireEvent.click(importButton)
  await flush()
  expect(rpc).not.toHaveBeenCalled()
  await chooseUnit('lb')
  fireEvent.click(screen.getByRole('button', { name: 'Import 2 workouts' }))
  await flush()
  expect(rpc).toHaveBeenCalledTimes(1)
  const [name, args] = rpc.mock.calls[0] as [
    string,
    { payload: { source: string; sessions: { workout: string; sets: { weight_kg: number }[] }[] } },
  ]
  expect(name).toBe('import_sessions')
  expect(args.payload.source).toBe('strong')
  expect(args.payload.sessions.map((s) => s.workout)).toEqual([
    'Imported from Strong',
    'Imported from Strong',
  ])
  expect(args.payload.sessions[0]?.sets.map((s) => s.weight_kg)).toEqual([0, 45.36])
  expect(screen.getByText('Added 2 workouts.')).toBeTruthy()
  expect(onImported).toHaveBeenCalledTimes(1)
  expect(onFailure).not.toHaveBeenCalled()
})

it('refuses a file that is not an export, or is too large, in plain words, and offers no import', async () => {
  render(<ImportHistory onFailure={vi.fn()} onImported={vi.fn()} onClose={() => {}} />)
  await choose('name,kg\nSquat,100')
  expect(screen.getByRole('alert').textContent).toMatch(/not a Strong or Hevy export/)
  expect(screen.queryByRole('button', { name: /^Import/ })).toBeNull()
  await choose('x'.repeat(5 * 1024 * 1024 + 1))
  expect(screen.getByRole('alert').textContent).toMatch(/larger than 5 MB/)
  expect(rpc).not.toHaveBeenCalled()
})

it('a refusal at the cap says only why, with what was added, never to try again', async () => {
  rpc.mockResolvedValue({ ok: true, data: { ok: false, error: 'too_many' } })
  render(<ImportHistory onFailure={vi.fn()} onImported={vi.fn()} onClose={() => {}} />)
  await choose(STRONG)
  await chooseUnit('kg')
  fireEvent.click(screen.getByRole('button', { name: 'Import 2 workouts' }))
  await flush()
  const alert = screen.getByRole('alert').textContent ?? ''
  expect(alert).toMatch(/as many workouts as the app keeps/)
  expect(alert).not.toMatch(/connection|again/)
})

it('a failed import is passed on and says to import the same file again', async () => {
  const onFailure = vi.fn()
  rpc.mockResolvedValue({ ok: false, error: { kind: 'offline' } })
  render(<ImportHistory onFailure={onFailure} onImported={vi.fn()} onClose={() => {}} />)
  await choose(STRONG)
  await chooseUnit('kg')
  fireEvent.click(screen.getByRole('button', { name: 'Import 2 workouts' }))
  await flush()
  expect(onFailure).toHaveBeenCalledWith({ kind: 'offline' })
  expect(screen.getByRole('alert').textContent).toMatch(/import the same file again/)
})

it('removes the workouts imported from one app after a confirm, says how many, and reads the history again', async () => {
  const onImported = vi.fn()
  rpc.mockResolvedValue({ ok: true, data: { ok: true, removed: 3 } })
  render(<ImportHistory onFailure={vi.fn()} onImported={onImported} onClose={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Remove workouts imported from Strong' }))
  await flush()
  expect(rpc).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  await flush()
  fireEvent.click(screen.getByRole('button', { name: 'Remove workouts imported from Hevy' }))
  await flush()
  expect(screen.getByText(/Remove every workout imported from Hevy/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Remove workouts imported from Hevy' }))
  await flush()
  expect(rpc).toHaveBeenCalledWith('remove_imported_sessions', { source: 'hevy' })
  expect(screen.getByText('Removed 3 workouts.')).toBeTruthy()
  expect(onImported).toHaveBeenCalledTimes(1)
})

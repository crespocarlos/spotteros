// Plan, "Ask for a new block" (request_new_block, block_request_status) and "What the coach used for this block".
import { act, cleanup, fireEvent, render, screen } from '@testing-library/preact'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  requested as BLOCK_REQUESTED,
  refused as blockRequestRefused,
} from '../i18n/en/blockRequest'
import {
  CoachInputsSheet,
  EXPERIENCE_LABELS,
  GOAL_LABELS,
  NewBlockSheet,
} from './BlockRequestSheet'
import { EXPERIENCE_OPTIONS, GOALS } from './onboarding/model'

const rpc = vi.fn()
vi.mock('../data', () => ({ data: { rpc: (...a: unknown[]) => rpc(...a) } }))

const flush = async (): Promise<void> => {
  await act(async () => {
    for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
  })
}

const status = (body: Record<string, unknown>) => ({
  ok: true,
  data: { ok: true, open: false, left: 2, limit: 2, ...body },
})

/** Answers by function name: the status first, then the request. */
const answer = (statusBody: Record<string, unknown>, requestBody?: Record<string, unknown>) =>
  rpc.mockImplementation(async (name: string) =>
    name === 'block_request_status' ? status(statusBody) : { ok: true, data: requestBody },
  )

const open = async (onFailure = vi.fn(() => false)): Promise<void> => {
  render(<NewBlockSheet onFailure={onFailure} onClose={() => {}} />)
  await flush()
}

beforeEach(() => rpc.mockReset())
afterEach(cleanup)

it('shows the budget, sends the chosen reason once, then the pending state', async () => {
  answer({ left: 1 }, { ok: true, left: 0 })
  await open()
  expect(screen.getByText('You can ask twice in 30 days. 1 left.')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Too hard' }))
  fireEvent.click(screen.getByRole('button', { name: 'Ask for a new block' }))
  await flush()
  expect(rpc).toHaveBeenCalledWith('request_new_block', { reason: 'too_hard' })
  expect(screen.getByRole('status').textContent).toBe(BLOCK_REQUESTED)
  expect(screen.queryByRole('button', { name: 'Ask for a new block' })).toBeNull()
})

it('a request already open shows the pending state with no picker; none left disables the button and says the server limit', async () => {
  answer({ open: true, left: 0 })
  await open()
  expect(screen.getByRole('status').textContent).toBe(BLOCK_REQUESTED)
  expect(screen.queryByRole('button', { name: 'Too hard' })).toBeNull()
  cleanup()
  answer({ left: 0, limit: 3 })
  await open()
  const ask = screen.getByRole('button', { name: 'Ask for a new block' }) as HTMLButtonElement
  expect(ask.disabled).toBe(true)
  expect(screen.getByText('You can ask 3 times in 30 days. None left now.')).toBeTruthy()
  expect(screen.getByText(/You have asked for 3 new blocks in the last 30 days/)).toBeTruthy()
})

it('a refusal is worded from the copy, and a refused person goes to handleFailure', async () => {
  answer({}, { ok: false, error: 'limit_reached' })
  await open()
  fireEvent.click(screen.getByRole('button', { name: 'Ask for a new block' }))
  await flush()
  expect(rpc).toHaveBeenCalledWith('request_new_block', { reason: null })
  expect(screen.getByRole('alert').textContent).toBe(blockRequestRefused('limit_reached', 2))
  cleanup()
  const onFailure = vi.fn(() => true)
  rpc.mockResolvedValue({ ok: true, data: { ok: false, error: 'removed' } })
  await open(onFailure)
  expect(onFailure).toHaveBeenCalledWith({ kind: 'removed' })
})

it('what the coach used: the answers in words, malformed values left out, the reason when asked', () => {
  render(
    <CoachInputsSheet
      inputs={{
        profile: {
          goal: 'strength',
          experience: 'beginner',
          days_min: 3,
          days_max: 4,
          session_minutes: 'sixty',
          equipment_count: 5,
        },
        adherence: 0.75,
        avg_effort: 3.5,
        planner: 'fallback',
        request: { reason: 'too_easy' },
      }}
      onClose={() => {}}
    />,
  )
  const rows = [...document.querySelectorAll('dl > div')].map((d) => d.textContent)
  expect(rows).toEqual([
    'GoalGet stronger',
    'ExperienceBeginner',
    'Days a week3 to 4',
    'Equipment5 items',
    'Workouts done last block75% of planned',
    'Average effort3.5 of 5',
    'Exercises chosen byThe standard planner',
    'You asked for this blockBecause it was too easy',
  ])
  // The standard planner never reads the notes: only the injuries, as filters.
  expect(screen.getByText(/Your injuries were used too/)).toBeTruthy()
  expect(screen.queryByText(/notes/)).toBeNull()
  cleanup()
  render(<CoachInputsSheet inputs={{ planner: 'model' }} onClose={() => {}} />)
  expect(screen.getByText(/Your notes and injuries were used too/)).toBeTruthy()
})

it("the sheet's goal and experience words are the form's", () => {
  expect(GOAL_LABELS).toEqual(Object.fromEntries(GOALS.map((g) => [g.value, g.label])))
  expect(EXPERIENCE_LABELS).toEqual(
    Object.fromEntries(EXPERIENCE_OPTIONS.map((g) => [g.value, g.label])),
  )
})

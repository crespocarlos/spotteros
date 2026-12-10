// exerciseApi: what rate_exercise, exclude_exercise, include_exercise, swap_exercise and
// unswap_exercise answer, as values, and the exclusions read.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Result } from './data.ts'
import { createExerciseApi } from './exerciseApi.ts'

type Rpc = Parameters<typeof createExerciseApi>[0]
type Query = Parameters<typeof createExerciseApi>[1]

const answering = (body: unknown, calls: unknown[][] = []): Rpc =>
  (async (name: string, args?: unknown) => {
    calls.push([name, args])
    return { ok: true, data: body } as Result<unknown>
  }) as unknown as Rpc
const failing = (kind: string): Rpc =>
  (async () => ({ ok: false, error: { kind } })) as unknown as Rpc
const noQuery = (async () => ({ ok: true, data: [] })) as unknown as Query
const api = (rpc: Rpc, query: Query = noQuery) => createExerciseApi(rpc, query)

const SLOT = { block_id: 9, day_index: 1, slot_index: 2 }

test('rateExercise sends the rating, the reasons and a trimmed note, and says whether it is now excluded', async () => {
  const calls: unknown[][] = []
  assert.deepEqual(
    await api(answering({ ok: true, excluded: true }, calls)).rateExercise(
      'squat',
      -1,
      ['hurts', 'too_hard'],
      '  knee  ',
    ),
    { ok: true, data: { done: true, excluded: true } },
  )
  assert.deepEqual(calls, [
    [
      'rate_exercise',
      { exercise_id: 'squat', rating: -1, reasons: ['hurts', 'too_hard'], note: 'knee' },
    ],
  ])
  const blank: unknown[][] = []
  await api(answering({ ok: true, excluded: false }, blank)).rateExercise('squat', 1, [], '   ')
  assert.deepEqual(
    blank,
    [['rate_exercise', { exercise_id: 'squat', rating: 1, reasons: [], note: null }]],
    'a blank note is sent as none',
  )
})

test('the swap calls name the slot by block, day and slot index', async () => {
  const calls: unknown[][] = []
  const a = api(answering({ ok: true }, calls))
  assert.deepEqual(await a.swapExercise(SLOT, 'dip'), { ok: true, data: { done: true } })
  assert.deepEqual(await a.unswapExercise(SLOT), { ok: true, data: { done: true } })
  assert.deepEqual(await a.excludeExercise('dip'), { ok: true, data: { done: true } })
  assert.deepEqual(await a.includeExercise('dip'), { ok: true, data: { done: true } })
  assert.deepEqual(calls, [
    ['swap_exercise', { ...SLOT, exercise_id: 'dip' }],
    ['unswap_exercise', SLOT],
    ['exclude_exercise', { exercise_id: 'dip' }],
    ['include_exercise', { exercise_id: 'dip' }],
  ])
})

test('every refusal of the functions is a reason; nothing was written', async () => {
  for (const reason of [
    'unknown_exercise',
    'invalid_rating',
    'invalid_reasons',
    'note_too_long',
    'no_schedule',
    'no_block',
    'stale_block',
    'no_slot',
    'no_alternatives',
    'not_an_option',
    'excluded',
    'already_on_day',
  ]) {
    assert.deepEqual(
      await api(answering({ ok: false, error: reason })).swapExercise(SLOT, 'x'),
      { ok: true, data: { done: false, reason } },
      reason,
    )
  }
})

test('signed out and not enrolled become the failures handleFailure acts on; anything else is an error', async () => {
  const kind = async (body: unknown) => {
    const r = await api(answering(body)).excludeExercise('x')
    return r.ok ? 'ok' : r.error.kind
  }
  assert.equal(await kind({ ok: false, error: 'not_signed_in' }), 'signed_out')
  assert.equal(await kind({ ok: false, error: 'not_enrolled' }), 'not_enrolled')
  assert.equal(await kind({ ok: false, error: 'something_new' }), 'error')
  assert.equal(await kind(null), 'error')
})

test('a transport failure passes through unchanged, so handleFailure sees the same kind', async () => {
  const a = api(failing('offline'), (async () => ({
    ok: false,
    error: { kind: 'offline' },
  })) as unknown as Query)
  for (const r of [
    await a.rateExercise('x', 0, [], null),
    await a.excludeExercise('x'),
    await a.includeExercise('x'),
    await a.swapExercise(SLOT, 'x'),
    await a.unswapExercise(SLOT),
    await a.loadExclusions(),
  ]) {
    assert.deepEqual(r, { ok: false, error: { kind: 'offline' } })
  }
})

test('loadExclusions reads the table newest first and keeps only well-formed rows', async () => {
  const steps: unknown[][] = []
  const row = {
    exercise_id: 'dip',
    exercise_name: 'Parallel bar dip',
    reason: 'asked',
    created_at: '2026-11-02T10:00:00.000Z',
  }
  const query = (async (run: (c: unknown) => unknown) => {
    const builder: Record<string, (...args: unknown[]) => unknown> = {}
    for (const m of ['from', 'select', 'order']) {
      builder[m] = (...args: unknown[]) => {
        steps.push([m, ...args])
        return builder
      }
    }
    run(builder)
    return { ok: true, data: [row, { exercise_id: 'x' }, null] }
  }) as unknown as Query
  assert.deepEqual(await api(answering(null), query).loadExclusions(), { ok: true, data: [row] })
  assert.deepEqual(steps, [
    ['from', 'exercise_exclusions'],
    ['select', 'exercise_id,exercise_name,reason,created_at'],
    ['order', 'created_at', { ascending: false }],
  ])
})

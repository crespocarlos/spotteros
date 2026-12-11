// recordsApi: the earlier best of each exercise key, from its sets with weight.
import assert from 'node:assert/strict'
import test from 'node:test'
import type { Result } from './data.ts'
import { createRecordsApi } from './recordsApi.ts'

type Query = Parameters<typeof createRecordsApi>[0]

/** A table read that notes each call's filters and answers the rows of its exercise key. */
const reading = (rows: Record<string, unknown[]>, calls: string[] = [], fail = ''): Query =>
  (async (run: (c: unknown) => unknown) => {
    let key = ''
    const chain: Record<string, (...a: unknown[]) => unknown> = {}
    for (const m of ['from', 'select', 'gt', 'order', 'limit']) chain[m] = () => chain
    chain.eq = (_column, value) => {
      key = String(value)
      return chain
    }
    run(chain)
    calls.push(key)
    if (key === fail) return { ok: false, error: { kind: 'offline' } } as Result<unknown>
    return { ok: true, data: rows[key] ?? [] } as Result<unknown>
  }) as unknown as Query

test('loadBests reads each key once and keeps the best counted set', async () => {
  const calls: string[] = []
  const api = createRecordsApi(
    reading(
      {
        // 100 × 5 is about 116.7 kg; 80 × 12 about 112; 120 × 15 has too many reps to count.
        bench: [
          { weight_kg: '120', reps: 15 },
          { weight_kg: '100', reps: 5 },
          { weight_kg: '80', reps: 12 },
        ],
      },
      calls,
    ),
  )
  assert.deepEqual(await api.loadBests(['bench', 'row', 'bench', '']), {
    ok: true,
    data: { bench: 116.7, row: null },
  })
  assert.deepEqual(calls, ['bench', 'row'], 'one read per distinct key, none for an empty one')
})

test('loadBests returns the failure of any read', async () => {
  const api = createRecordsApi(reading({}, [], 'row'))
  assert.deepEqual(await api.loadBests(['bench', 'row']), {
    ok: false,
    error: { kind: 'offline' },
  })
})

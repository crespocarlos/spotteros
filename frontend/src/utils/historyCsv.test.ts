// The history CSV: one row per set in session order, kilograms and pounds, text cells a spreadsheet cannot run.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SetRow } from '../types.ts'
import { historyCsv } from './historyCsv.ts'
import { parseCsv } from './importCsv.ts'

const set = (
  session_id: number,
  exercise_key: string,
  set_index: number,
  extra: Partial<SetRow> = {},
): SetRow => ({
  session_id,
  exercise_key,
  set_index,
  weight_kg: 0,
  reps: null,
  seconds: null,
  rpe: null,
  ...extra,
})

test('rows in session order, then exercise and set; weights in kg and lb; a set of an unknown session is left out', () => {
  const sessions = [
    {
      id: 2,
      workout: 'Workout 7',
      day: 'Push, heavy',
      logged_at: '2026-03-02T10:00:00.000Z',
      effort: 4,
    },
    {
      id: 1,
      workout: '=HYPERLINK("x")',
      day: 'Pull "A"',
      logged_at: '2026-03-01T10:00:00.000Z',
      effort: null,
    },
  ]
  const sets = [
    set(2, 'flat-barbell-bench-press', 2, { weight_kg: 100, reps: 5, rpe: 8.5 }),
    set(2, 'flat-barbell-bench-press', 1, { weight_kg: 100, reps: 5 }),
    set(1, 'plank', 1, { seconds: 60 }),
    set(9, 'pull-up', 1, { reps: 8 }),
  ]
  const csv = historyCsv(sessions, sets, 'UTC')
  assert.ok(csv.endsWith('\r\n'))
  assert.deepEqual(parseCsv(csv), [
    [
      'date',
      'block',
      'workout',
      'exercise',
      'exercise_id',
      'set',
      'weight_kg',
      'weight_lb',
      'reps',
      'seconds',
      'rpe',
      'effort',
    ],
    [
      '2026-03-01',
      `'=HYPERLINK("x")`,
      'Pull "A"',
      'Plank',
      'plank',
      '1',
      '0',
      '0',
      '',
      '60',
      '',
      '',
    ],
    [
      '2026-03-02',
      'Workout 7',
      'Push, heavy',
      'Flat barbell bench press',
      'flat-barbell-bench-press',
      '1',
      '100',
      '220.5',
      '5',
      '',
      '',
      '4',
    ],
    [
      '2026-03-02',
      'Workout 7',
      'Push, heavy',
      'Flat barbell bench press',
      'flat-barbell-bench-press',
      '2',
      '100',
      '220.5',
      '5',
      '',
      '8.5',
      '4',
    ],
  ])
})

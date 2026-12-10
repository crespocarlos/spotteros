import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Exercise, Schedule } from '../types.ts'
import { applySwaps } from './applySwaps.ts'

const ex = (id: string, day: number, slot: number, extra: Partial<Exercise> = {}): Exercise => ({
  id,
  name: `Name ${id}`,
  prescription: '3 / 8 to 12',
  rest: '90s',
  day_index: day,
  slot_index: slot,
  ...extra,
})

const option = (id: string, day: number, slot: number): Exercise => ex(id, day, slot)

// Day 1's exercises are listed out of slot order, so matching by position would pick the wrong one.
const SCHEDULE: Schedule = {
  title: 'Workout 30',
  from_date: '2026-11-01',
  to_date: '2026-11-28',
  block_id: 7,
  days: [
    {
      title: 'Push',
      exercises: [
        ex('bench', 0, 0, { swapOptions: [option('db-bench', 0, 0), option('dip', 0, 0)] }),
        ex('fly', 0, 1, { swapOptions: [option('pec-deck', 0, 1), option('bench', 0, 1)] }),
      ],
    },
    {
      title: 'Pull',
      exercises: [
        ex('curl', 1, 1, { swapOptions: [option('hammer', 1, 1)] }),
        ex('row', 1, 0, { swapOptions: [option('pulldown', 1, 0)] }),
      ],
    },
  ],
}

test('a swap replaces the slot it names by day_index and slot_index, not by position', () => {
  const out = applySwaps(SCHEDULE, [{ day_index: 1, slot_index: 0, to_exercise_id: 'pulldown' }])
  const pull = out.days[1]?.exercises
  assert.equal(pull?.[0]?.id, 'curl', 'the first listed exercise is untouched')
  assert.deepEqual(pull?.[1], {
    ...option('pulldown', 1, 0),
    swapOptions: [option('pulldown', 1, 0)],
    swappedFrom: { id: 'row', name: 'Name row' },
  })
  assert.equal(out.days[0], SCHEDULE.days[0], 'a day without a swap keeps its object')
  assert.equal(out.title, SCHEDULE.title, 'the title (and so the storage key) is unchanged')
  assert.equal(SCHEDULE.days[1]?.exercises[1]?.id, 'row', 'the input is not changed')
})

test('the swapped exercise keeps the slot indexes and options, so it can be swapped again or undone', () => {
  const out = applySwaps(SCHEDULE, [{ day_index: 0, slot_index: 0, to_exercise_id: 'dip' }])
  const slot = out.days[0]?.exercises[0]
  assert.equal(slot?.id, 'dip')
  assert.deepEqual([slot?.day_index, slot?.slot_index], [0, 0])
  assert.deepEqual(
    slot?.swapOptions?.map((o) => o.id),
    ['db-bench', 'dip'],
  )
})

test('no swaps, or swaps that cannot apply, return the same schedule', () => {
  assert.equal(applySwaps(SCHEDULE, []), SCHEDULE)
  const ignored = applySwaps(SCHEDULE, [
    { day_index: 0, slot_index: 0, to_exercise_id: 'squat' }, // not an option of the slot
    { day_index: 0, slot_index: 1, to_exercise_id: 'bench' }, // already on that day
    { day_index: 5, slot_index: 0, to_exercise_id: 'pulldown' }, // no such slot
  ])
  assert.equal(ignored, SCHEDULE)
})

test('a block saved before swaps (no indexes, no options) is left alone', () => {
  const old: Schedule = {
    ...SCHEDULE,
    days: [{ title: 'Push', exercises: [{ name: 'Bench', prescription: '3 / 8', rest: '90s' }] }],
  }
  assert.equal(applySwaps(old, [{ day_index: 0, slot_index: 0, to_exercise_id: 'dip' }]), old)
})

const legs = (exercises: Exercise[]): Schedule => ({
  ...SCHEDULE,
  days: [{ title: 'Legs', exercises }],
})

// Slot A holds x (option y), slot B holds z (option x). A→Y, B→X, Undo A, A→Y leaves the open rows
// [B→X, A→Y]: applied one by one, B→X met a day where A still held x and was dropped.
test('swaps are checked against the final day, so the order of the rows does not matter', () => {
  const day = legs([
    ex('x', 0, 0, { swapOptions: [option('y', 0, 0)] }),
    ex('z', 0, 1, { swapOptions: [option('x', 0, 1)] }),
  ])
  const rows = [
    { day_index: 0, slot_index: 1, to_exercise_id: 'x' },
    { day_index: 0, slot_index: 0, to_exercise_id: 'y' },
  ]
  for (const order of [rows, [...rows].reverse()]) {
    const ids = applySwaps(day, order).days[0]?.exercises.map((e) => e.id)
    assert.deepEqual(ids, ['y', 'x'])
  }
})

test('a swap that duplicates the final day is ignored, and so is one exposed by that', () => {
  const day = legs([
    ex('x', 0, 0, { swapOptions: [option('y', 0, 0)] }),
    ex('z', 0, 1, { swapOptions: [option('x', 0, 1)] }),
    ex('w', 0, 2, { swapOptions: [option('y', 0, 2)] }),
  ])
  // A→Y and C→Y collide; dropping A→Y restores x in slot A, which then collides with B→X.
  const out = applySwaps(day, [
    { day_index: 0, slot_index: 0, to_exercise_id: 'y' },
    { day_index: 0, slot_index: 1, to_exercise_id: 'x' },
    { day_index: 0, slot_index: 2, to_exercise_id: 'y' },
  ])
  assert.deepEqual(
    out.days[0]?.exercises.map((e) => e.id),
    ['x', 'z', 'y'],
  )
})

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { bestE1rm, type CountedSet, newRecord } from './records.ts'

const s = (weight_kg: number, reps: number | null): CountedSet => ({ weight_kg, reps })

describe('newRecord: a workout beats every earlier one', () => {
  // Earlier best: 100 kg x 5 is about 116.7 kg for one rep.
  const previous = bestE1rm([s(100, 5), s(90, 5)])
  const cases: {
    name: string
    sets: CountedSet[]
    previous: number | null
    want: number | null
  }[] = [
    { name: 'first ever set: the baseline', sets: [s(100, 5)], previous: null, want: null },
    { name: 'equal is not a record', sets: [s(100, 5)], previous, want: null },
    { name: 'heavier at the same reps', sets: [s(102.5, 5)], previous, want: 119.6 },
    { name: 'more reps at the same weight', sets: [s(100, 6)], previous, want: 120 },
    {
      name: 'the best set of the workout counts',
      sets: [s(60, 5), s(105, 5)],
      previous,
      want: 122.5,
    },
    { name: 'bodyweight (0 kg) is ignored', sets: [s(0, 30)], previous, want: null },
    { name: 'a timed set is ignored', sets: [s(0, null)], previous, want: null },
    { name: 'more than 12 reps is ignored', sets: [s(100, 13)], previous, want: null },
  ]
  for (const c of cases) {
    it(c.name, () => assert.equal(newRecord(c.sets, c.previous), c.want))
  }
  it('the earlier best is the highest counted set', () => assert.equal(previous, 116.7))
})

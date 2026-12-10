import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import type { Exercise, SetRow } from '../types.ts'
import {
  allDone,
  chipLabel,
  clampReps,
  clampWeight,
  controlDefault,
  effectiveKind,
  entryFrom,
  keysWithSets,
  lastSummary,
  MAX_SETS,
  payloadSets,
  setCount,
  spokenControl,
  stepReps,
  stepSeconds,
  stepWeight,
  targetLabel,
} from './setEntries.ts'

const bench: Exercise = {
  id: 'bench-press',
  name: 'Bench Press',
  prescription: '4 / 6 to 8',
  rest: '2m',
  sets: 4,
  rep_min: 6,
  rep_max: 8,
  rest_s: 120,
}
const last = (set_index: number, weight_kg: number, reps: number): SetRow => ({
  exercise_key: 'bench-press',
  session_id: 1,
  set_index,
  weight_kg,
  reps,
  rpe: null,
})

describe('steps and bounds', () => {
  it('the weight moves 2.5 kg at a time inside 0 to 1000', () => {
    assert.equal(stepWeight(60, 1), 62.5)
    assert.equal(stepWeight(60, -1), 57.5)
    assert.equal(stepWeight(0, -1), 0)
    assert.equal(stepWeight(999, 1), 1000)
    assert.equal(stepWeight(1000, 1), 1000)
  })
  it('the reps move 1 at a time inside 0 to 100', () => {
    assert.equal(stepReps(8, 1), 9)
    assert.equal(stepReps(0, -1), 0)
    assert.equal(stepReps(100, 1), 100)
  })
  it('typed values are clamped, rounded and never NaN', () => {
    assert.equal(clampWeight(5000), 1000)
    assert.equal(clampWeight(-3), 0)
    assert.equal(clampWeight(62.345), 62.35)
    assert.equal(clampWeight(Number.NaN), 0)
    assert.equal(clampReps(250), 100)
    assert.equal(clampReps(7.6), 8)
  })
})

describe('the exercise', () => {
  it('set count: the coach number, the prescription, else 3, never above the cap', () => {
    assert.equal(setCount(bench), 4)
    assert.equal(setCount({ name: 'x', prescription: '5 / 5', rest: '1m' }), 5)
    assert.equal(setCount({ name: 'x', prescription: 'a few', rest: '1m' }), 3)
    assert.equal(setCount({ ...bench, sets: 99 }), MAX_SETS)
  })
  it('target label from the coach fields or the prescription', () => {
    assert.equal(targetLabel(bench), '6–8 reps')
    assert.equal(targetLabel({ name: 'x', prescription: '3 / 12', rest: '1m' }), '12 reps')
    assert.equal(
      targetLabel({ name: 'x', prescription: '3 / 20 seconds each side', rest: '1m' }),
      '20 s',
    )
    assert.equal(targetLabel({ name: 'x', prescription: 'whatever', rest: '1m' }), '')
  })
  it('control default: the weight and reps seen most often last time, the first on a tie', () => {
    assert.deepEqual(controlDefault(bench, [last(1, 60, 8), last(2, 60, 8), last(3, 57.5, 6)]), {
      weight: 60,
      reps: 8,
      seconds: 30,
      weighted: true,
    })
    assert.deepEqual(controlDefault(bench, [last(1, 60, 8), last(2, 62.5, 7)]), {
      weight: 60,
      reps: 8,
      seconds: 30,
      weighted: true,
    })
  })
  it('control default with no history: empty weight and the top of the target as reps', () => {
    assert.deepEqual(controlDefault(bench, undefined), {
      weight: 0,
      reps: 8,
      seconds: 30,
      weighted: false,
    })
    assert.deepEqual(controlDefault(bench, []), {
      weight: 0,
      reps: 8,
      seconds: 30,
      weighted: false,
    })
    assert.deepEqual(controlDefault({ name: 'x', prescription: '3 / 12', rest: '1m' }, undefined), {
      weight: 0,
      reps: 12,
      seconds: 30,
      weighted: false,
    })
  })
  it('last time as one line', () => {
    assert.equal(
      lastSummary([last(1, 60, 8), last(2, 60, 8), last(3, 60, 7), last(4, 55, 6)]),
      '60 kg × 8, 8, 7; 55 kg × 6',
    )
    assert.equal(lastSummary([last(1, 0, 12)]), 'Bodyweight × 12')
    assert.equal(lastSummary(undefined), '')
  })
})

describe('the three ways to log', () => {
  const hold = (set_index: number, seconds: number): SetRow => ({
    exercise_key: 'plank',
    session_id: 1,
    set_index,
    weight_kg: 0,
    reps: null,
    seconds,
    rpe: null,
  })
  const plank: Exercise = {
    id: 'plank',
    name: 'Plank',
    prescription: '3 / 10 to 15',
    rest: '30s',
    sets: 3,
  }
  it('the kind the coach wrote wins; an older block is derived from its id and prescription, never bodyweight by guess', () => {
    assert.equal(effectiveKind({ ...bench, logging: 'reps' }, undefined), 'reps')
    assert.equal(effectiveKind(bench, undefined), 'weight_reps')
    assert.equal(effectiveKind(plank, undefined), 'time')
    assert.equal(
      effectiveKind({ name: 'x', prescription: '3 / 20 seconds each side', rest: '1m' }, undefined),
      'time',
    )
  })
  it('last time refines it: all holds make a hold, all 0 kg makes bodyweight', () => {
    assert.equal(effectiveKind(bench, [last(1, 0, 12), last(2, 0, 10)]), 'reps')
    assert.equal(effectiveKind(bench, [last(1, 0, 12), last(2, 20, 10)]), 'weight_reps')
    assert.equal(effectiveKind({ ...bench, logging: 'weight_reps' }, [hold(1, 30)]), 'time')
  })
  it('a hold starts at last time or the prescribed duration, 30 s without one, and steps by 5', () => {
    assert.equal(controlDefault(plank, [hold(1, 45), hold(2, 40), hold(3, 45)], 'time').seconds, 45)
    assert.equal(
      controlDefault({ ...plank, prescription: '3 / 20 seconds' }, undefined, 'time').seconds,
      20,
    )
    assert.equal(
      controlDefault({ ...plank, prescription: '2 / 1 min' }, undefined, 'time').seconds,
      60,
    )
    assert.equal(controlDefault(plank, undefined, 'time').seconds, 30)
    assert.equal(stepSeconds(30, 1), 35)
    assert.equal(stepSeconds(2, -1), 0)
    assert.equal(stepSeconds(3598, 1), 3600)
  })
  it('a confirmed set takes weight and reps, reps alone, or seconds', () => {
    const ctl = { weight: 60, reps: 8, seconds: 45, weighted: false }
    assert.deepEqual(entryFrom('weight_reps', ctl), { weight: 60, reps: 8, done: true })
    assert.deepEqual(entryFrom('reps', ctl), { weight: 0, reps: 8, done: true })
    assert.deepEqual(entryFrom('reps', { ...ctl, weighted: true }), {
      weight: 60,
      reps: 8,
      done: true,
    })
    assert.deepEqual(entryFrom('time', ctl), { weight: 0, reps: 0, seconds: 45, done: true })
  })
  it('the chip and the spoken text by kind', () => {
    const ctl = { weight: 60, reps: 8, seconds: 45, weighted: false }
    assert.equal(chipLabel('weight_reps', ctl), '60 kg × 8')
    assert.equal(chipLabel('weight_reps', { ...ctl, weight: 0 }), 'Add kg · 8 reps')
    assert.equal(chipLabel('reps', ctl), '8 reps')
    assert.equal(chipLabel('reps', { ...ctl, weighted: true }), '60 kg × 8')
    assert.equal(chipLabel('time', ctl), '45 s')
    assert.equal(spokenControl('weight_reps', ctl), '60 kilograms, 8 reps')
    assert.equal(spokenControl('reps', ctl), '8 reps')
    assert.equal(spokenControl('time', ctl), '45 seconds')
  })
  it('the last time line by kind', () => {
    assert.equal(lastSummary([last(1, 60, 8), last(2, 60, 8), last(3, 60, 7)]), '60 kg × 8, 8, 7')
    assert.equal(
      lastSummary([last(1, 0, 12), last(2, 0, 10), last(3, 0, 9)], 'reps'),
      '12, 10, 9 reps',
    )
    assert.equal(lastSummary([hold(1, 45), hold(2, 40)], 'time'), '45 s, 40 s')
  })
  it('the target of a hold is shown only when the prescription names a duration', () => {
    assert.equal(targetLabel(plank, 'time'), '')
    assert.equal(targetLabel({ ...plank, prescription: '3 / 20 seconds' }, 'time'), '20 s')
  })
  it('a timed set is sent as seconds with no reps; a bodyweight set as 0 kg with reps', () => {
    assert.deepEqual(
      payloadSets([
        { key: 'plank', row: [{ weight: 0, reps: 0, seconds: 45, done: true }] },
        { key: 'push-up', row: [{ weight: 0, reps: 12, done: true }] },
        { key: 'bench', row: [{ weight: 60, reps: 8, done: true }] },
      ]),
      [
        { exercise_key: 'plank', set_index: 1, weight_kg: 0, reps: null, seconds: 45 },
        { exercise_key: 'push-up', set_index: 1, weight_kg: 0, reps: 12 },
        { exercise_key: 'bench', set_index: 1, weight_kg: 60, reps: 8 },
      ],
    )
  })
})

describe('the payload', () => {
  const row = [
    { weight: 60, reps: 8, done: true },
    null,
    { weight: 62.5, reps: 6, done: false },
    { weight: 65, reps: 5, done: true },
  ]
  it('only confirmed sets, numbered 1..n per key in order', () => {
    assert.deepEqual(payloadSets([{ key: 'bench-press', row }]), [
      { exercise_key: 'bench-press', set_index: 1, weight_kg: 60, reps: 8 },
      { exercise_key: 'bench-press', set_index: 2, weight_kg: 65, reps: 5 },
    ])
  })
  it('exercises that share a key are merged into one list and renumbered', () => {
    const out = payloadSets([
      {
        key: 'curl',
        row: [
          { weight: 10, reps: 12, done: true },
          { weight: 10, reps: 11, done: true },
        ],
      },
      { key: 'row', row: [{ weight: 40, reps: 8, done: true }] },
      { key: 'curl', row: [{ weight: 12, reps: 10, done: true }] },
    ])
    assert.deepEqual(
      out.filter((s) => s.exercise_key === 'curl').map((s) => [s.set_index, s.weight_kg]),
      [
        [1, 10],
        [2, 10],
        [3, 12],
      ],
    )
    assert.deepEqual(
      out.filter((s) => s.exercise_key === 'row').map((s) => s.set_index),
      [1],
    )
  })
  it('an empty key sends nothing and one key sends at most 50 sets', () => {
    const many = Array.from({ length: 60 }, () => ({ weight: 1, reps: 1, done: true }))
    assert.deepEqual(payloadSets([{ key: '', row: many }]), [])
    assert.equal(payloadSets([{ key: 'k', row: many }]).length, 50)
  })
  it('keys with a confirmed set, and the completion helpers', () => {
    assert.deepEqual(
      [
        ...keysWithSets([
          { key: 'a', row },
          { key: 'b', row: [null] },
          { key: '', row },
        ]),
      ],
      ['a'],
    )
    assert.equal(allDone(row, 4), false)
    assert.equal(allDone([{ weight: 1, reps: 1, done: true }], 1), true)
    assert.equal(allDone([], 3), false)
  })
})

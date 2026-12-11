import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Exercise, SetRow } from '../types.ts'
import {
  type Deload,
  type LoadSuggestion,
  type SuggestLoadInput,
  suggestLoad,
} from './progression.ts'

const bench: Exercise = {
  id: 'bench',
  name: 'Bench Press',
  prescription: '4 / 6 to 8',
  rest: '120s',
  sets: 4,
  logging: 'weight_reps',
}

/** Last time's sets (session 7), one `[kg, reps]` pair per set. */
const sets = (...pairs: [kg: number, reps: number][]): SetRow[] =>
  pairs.map(([weight_kg, reps], i) => ({
    exercise_key: 'bench',
    session_id: 7,
    set_index: i + 1,
    weight_kg,
    reps,
    rpe: null,
  }))

/** One earlier workout of 8-rep sets, as `loadRecentSets` returns it. */
const workout = (session_id: number, ...kgs: number[]): SetRow[] =>
  kgs.map((weight_kg, i) => ({
    exercise_key: 'bench',
    session_id,
    set_index: i + 1,
    weight_kg,
    reps: 8,
    rpe: null,
  }))

// A block from 2026-06-01; its deload week starts 2026-06-22.
const BLOCK_FROM = '2026-06-01'
const LAST_DAY = '2026-06-18'
const DELOAD: Deload = { multiplier: 0.9, since: '2026-06-22' }
// Last time in the previous block's last week, lighter than the workouts before it.
const AFTER_DELOAD: Partial<SuggestLoadInput> = {
  last: sets([55, 8], [55, 8]),
  lastDay: '2026-05-28',
  earlier: [...workout(7, 55, 55), ...workout(6, 62.5, 62.5), ...workout(5, 60, 60)],
}

const input = (extra: Partial<SuggestLoadInput>): SuggestLoadInput => ({
  exercise: bench,
  last: undefined,
  lastDay: LAST_DAY,
  unit: 'kg',
  blockFrom: BLOCK_FROM,
  deload: null,
  ...extra,
})

const UP = 'you hit 8 reps on every set, now aim for 6'

test('suggestLoad: double progression from last time, a deload, and nothing without history', () => {
  const cases: { name: string; in: Partial<SuggestLoadInput>; want: LoadSuggestion | null }[] = [
    {
      name: 'every set at the top of the range: up one step, aiming for the bottom',
      in: { last: sets([60, 8], [60, 8], [60, 8], [60, 8]) },
      want: { weightKg: 62.5, reps: 6, reason: `+2.5 kg: ${UP}` },
    },
    {
      name: 'a set below the bottom: the same weight, aiming for the bottom (two misses in a row too: one workout is all there is)',
      in: { last: sets([60, 8], [60, 7], [60, 6], [60, 5]) },
      want: { weightKg: 60, reps: 6, reason: 'Same weight: aim for 6 reps' },
    },
    {
      name: 'inside the range: the same weight, aiming for the top',
      in: { last: sets([60, 8], [60, 8], [60, 7], [60, 6]) },
      want: { weightKg: 60, reps: 8, reason: 'Same weight: aim for 8 reps' },
    },
    {
      name: 'mixed weights: a lighter back-off set does not hold the working weight back',
      in: { last: sets([60, 8], [60, 8], [60, 8], [50, 5]) },
      want: { weightKg: 62.5, reps: 6, reason: `+2.5 kg: ${UP}` },
    },
    {
      name: 'mixed weights: only the heaviest sets count',
      in: { last: sets([60, 8], [62.5, 7], [62.5, 6]) },
      want: { weightKg: 62.5, reps: 8, reason: 'Same weight: aim for 8 reps' },
    },
    {
      name: 'a single rep target ("4 / 8") is both the top and the bottom',
      in: { exercise: { ...bench, prescription: '4 / 8' }, last: sets([60, 8], [60, 8]) },
      want: {
        weightKg: 62.5,
        reps: 8,
        reason: '+2.5 kg: you hit 8 reps on every set, now aim for 8',
      },
    },
    {
      name: 'the deload week: x 0.9, down to a plate mark (56.25 is 55)',
      in: { last: sets([62.5, 8], [62.5, 8]), deload: DELOAD },
      want: { weightKg: 55, reps: 8, reason: 'Deload: 90%' },
    },
    {
      name: 'the deload week, last time already in it: the weight is not cut twice',
      in: { last: sets([55, 8], [55, 8]), lastDay: '2026-06-23', deload: DELOAD },
      want: { weightKg: 55, reps: 8, reason: 'Deload: 90%' },
    },
    {
      name: 'the deload week, the day of last time unknown: the cut is not skipped',
      in: { last: sets([55, 8], [55, 8]), lastDay: '', deload: DELOAD },
      want: { weightKg: 47.5, reps: 8, reason: 'Deload: 90%' },
    },
    {
      name: 'the deload week of a block without a week plan: no multiplier, no increase',
      in: { last: sets([60, 8], [60, 8]), deload: { ...DELOAD, multiplier: 1 } },
      want: { weightKg: 60, reps: 8, reason: 'Deload: same weight' },
    },
    {
      name: 'week 1 after a deload: back to the heaviest of the workouts before the lighter one',
      in: AFTER_DELOAD,
      want: { weightKg: 62.5, reps: 8, reason: 'Back to 62.5 kg after the deload' },
    },
    {
      name: 'week 1 after a deload, 62.5 x 6, 6, 5 before it: back to 62.5, aiming for the bottom',
      in: {
        ...AFTER_DELOAD,
        earlier: [
          ...workout(7, 55, 55),
          ...workout(6, 62.5, 62.5, 62.5).map((s, i) => ({ ...s, reps: [6, 6, 5][i] ?? 6 })),
        ],
      },
      want: { weightKg: 62.5, reps: 6, reason: 'Back to 62.5 kg after the deload' },
    },
    {
      name: 'week 1 after a deload, last time already the heaviest: double progression as usual',
      in: { ...AFTER_DELOAD, earlier: [...workout(7, 55, 55), ...workout(6, 52.5, 52.5)] },
      want: { weightKg: 57.5, reps: 6, reason: `+2.5 kg: ${UP}` },
    },
    {
      name: 'last time more than two weeks before the block: no restore',
      in: { ...AFTER_DELOAD, lastDay: '2026-05-10' },
      want: { weightKg: 57.5, reps: 6, reason: `+2.5 kg: ${UP}` },
    },
    {
      name: 'the day of last time unknown: no restore',
      in: { ...AFTER_DELOAD, lastDay: '' },
      want: { weightKg: 57.5, reps: 6, reason: `+2.5 kg: ${UP}` },
    },
    {
      name: 'an lb person: up to the next 5 lb mark (61.23 kg is 135 lb, 140 lb is 63.5 kg)',
      in: { last: sets([61.23, 8], [61.23, 8]), unit: 'lb' },
      want: { weightKg: 63.5, reps: 6, reason: `+5 lb: ${UP}` },
    },
    {
      name: 'an lb person in the deload week: 121.5 lb down to 120 lb',
      in: { last: sets([61.23, 8], [61.23, 8]), unit: 'lb', deload: DELOAD },
      want: { weightKg: 54.43, reps: 8, reason: 'Deload: 90%' },
    },
    {
      name: 'a swapped exercise: its own sets and its own rep range',
      in: {
        exercise: {
          ...bench,
          id: 'db_bench',
          name: 'Dumbbell Bench Press',
          prescription: '3 / 10 to 12',
          sets: 3,
          swappedFrom: { id: 'bench', name: 'Bench Press' },
        },
        last: sets([20, 12], [20, 12], [20, 12]),
      },
      want: {
        weightKg: 22.5,
        reps: 10,
        reason: '+2.5 kg: you hit 12 reps on every set, now aim for 10',
      },
    },
    { name: 'no history', in: { last: undefined }, want: null },
    { name: 'no sets', in: { last: [] }, want: null },
    {
      name: 'bodyweight: no load',
      in: { exercise: { ...bench, logging: 'reps' }, last: sets([0, 12], [0, 12]) },
      want: null,
    },
    {
      name: 'no rep target to judge by',
      in: { exercise: { ...bench, prescription: 'as many as you can' }, last: sets([60, 8]) },
      want: null,
    },
  ]
  for (const c of cases) assert.deepEqual(suggestLoad(input(c.in)), c.want, c.name)
})

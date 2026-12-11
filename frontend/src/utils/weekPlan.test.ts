import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deloadSets } from '../../../coach/plan/phase.ts'
import type { Schedule, WeekPlanEntry } from '../types.ts'
import type { Deload } from './progression.ts'
import { applySetsMultiplier, blockWeek, currentDeload, scaleSets } from './weekPlan.ts'

const week = (n: number, kind: WeekPlanEntry['kind'], m: number): WeekPlanEntry => ({
  week: n,
  kind,
  sets_multiplier: m,
  load_multiplier: kind === 'deload' ? 0.9 : 1,
})
const PLAN = [week(1, 'build', 1), week(2, 'build', 1), week(3, 'build', 1), week(4, 'deload', 0.6)]

// A four-week block, 2026-06-01 to 2026-06-28.
const SCHEDULE: Schedule = {
  title: 'Workout 8',
  from_date: '2026-06-01',
  to_date: '2026-06-28',
  week_plan: PLAN,
  days: [
    {
      title: 'Upper',
      exercises: [
        {
          name: 'Bench',
          prescription: '4 / 6 to 8',
          rest: '120s',
          sets: 4,
          swapOptions: [{ name: 'DB bench', prescription: '5 / 8', rest: '90s', sets: 5 }],
        },
        // An older exercise: the sets only in the prescription.
        { name: 'Plank', prescription: '3 / 30 seconds', rest: '60s' },
        // Nothing to scale: left as it is.
        { name: 'Walk', prescription: 'easy pace', rest: '' },
      ],
    },
  ],
}

test('blockWeek: the week of today and its sets multiplier', () => {
  const cases: {
    name: string
    schedule: Schedule
    today: string
    want: ReturnType<typeof blockWeek>
  }[] = [
    {
      name: 'a build week',
      schedule: SCHEDULE,
      today: '2026-06-10',
      want: { week: 2, weeks: 4, deload: false, setsMultiplier: 1 },
    },
    {
      name: 'the deload week',
      schedule: SCHEDULE,
      today: '2026-06-22',
      want: { week: 4, weeks: 4, deload: true, setsMultiplier: 0.6 },
    },
    {
      name: 'the last evening of the block',
      schedule: SCHEDULE,
      today: '2026-06-28',
      want: { week: 4, weeks: 4, deload: true, setsMultiplier: 0.6 },
    },
    { name: 'before the block', schedule: SCHEDULE, today: '2026-05-31', want: null },
    { name: 'after the block', schedule: SCHEDULE, today: '2026-06-29', want: null },
    {
      name: 'no week_plan (an older block): the last week is the deload, the sets stay',
      schedule: { ...SCHEDULE, week_plan: undefined as never },
      today: '2026-06-22',
      want: { week: 4, weeks: 4, deload: true, setsMultiplier: 1 },
    },
    {
      name: 'a week the plan does not list',
      schedule: { ...SCHEDULE, week_plan: PLAN.slice(0, 3) },
      today: '2026-06-22',
      want: { week: 4, weeks: 4, deload: false, setsMultiplier: 1 },
    },
    {
      name: 'an early deload: week 3 is lighter too',
      schedule: {
        ...SCHEDULE,
        week_plan: [...PLAN.slice(0, 2), week(3, 'deload', 0.6), PLAN[3] as WeekPlanEntry],
      },
      today: '2026-06-16',
      want: { week: 3, weeks: 4, deload: true, setsMultiplier: 0.6 },
    },
  ]
  for (const c of cases) assert.deepEqual(blockWeek(c.schedule, c.today), c.want, c.name)
})

test('currentDeload: the load multiplier and the first day of the lighter weeks', () => {
  const early: Schedule = {
    ...SCHEDULE,
    week_plan: [...PLAN.slice(0, 2), week(3, 'deload', 0.6), PLAN[3] as WeekPlanEntry],
  }
  const cases: { name: string; schedule: Schedule; today: string; want: Deload | null }[] = [
    { name: 'a build week', schedule: SCHEDULE, today: '2026-06-10', want: null },
    {
      name: 'the deload week',
      schedule: SCHEDULE,
      today: '2026-06-24',
      want: { multiplier: 0.9, since: '2026-06-22' },
    },
    {
      name: 'the second of two deload weeks: they began a week earlier',
      schedule: early,
      today: '2026-06-24',
      want: { multiplier: 0.9, since: '2026-06-15' },
    },
    {
      name: 'no week plan: lighter, with no multiplier',
      schedule: { ...SCHEDULE, week_plan: undefined as never },
      today: '2026-06-24',
      want: { multiplier: 1, since: '2026-06-22' },
    },
    { name: 'after the block', schedule: SCHEDULE, today: '2026-06-29', want: null },
  ]
  for (const c of cases) assert.deepEqual(currentDeload(c.schedule, c.today), c.want, c.name)
})

test('scaleSets rounds up with a floor of 1, as the coach does', () => {
  const cases: [sets: number, multiplier: number, want: number][] = [
    [5, 0.6, 3],
    [4, 0.6, 3],
    [3, 0.6, 2],
    [2, 0.6, 2],
    [1, 0.6, 1],
    [1, 0.1, 1],
    [4, 1, 4],
  ]
  for (const [sets, m, want] of cases) assert.equal(scaleSets(sets, m), want, `${sets} x ${m}`)
  // The coach's deload rounding (`deloadSets`, used for its own numbers) must give the same sets.
  for (let sets = 1; sets <= 10; sets++)
    assert.equal(scaleSets(sets, 0.6), deloadSets(sets), `${sets} sets`)
})

test('applySetsMultiplier scales the sets and the prescription, options too, and never the saved schedule', () => {
  const before = JSON.stringify(SCHEDULE)
  assert.equal(applySetsMultiplier(SCHEDULE, 1), SCHEDULE)
  const [bench, plank, walk] = applySetsMultiplier(SCHEDULE, 0.6).days[0]?.exercises ?? []
  assert.deepEqual([bench?.sets, bench?.prescription], [3, '3 / 6 to 8'])
  assert.deepEqual(
    [bench?.swapOptions?.[0]?.sets, bench?.swapOptions?.[0]?.prescription],
    [3, '3 / 8'],
  )
  assert.deepEqual([plank?.sets, plank?.prescription], [2, '2 / 30 seconds'])
  assert.deepEqual(walk, SCHEDULE.days[0]?.exercises[2])
  assert.equal(JSON.stringify(SCHEDULE), before)
})

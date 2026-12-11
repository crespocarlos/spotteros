import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EFFORT_LOW } from '../stats/bands.ts'
import type { Schedule, SessionRow } from '../types.ts'
import { applyWeekAdjustment, type WeekAdjustment, weekAdjustment } from './weekAdjust.ts'
import type { BlockWeek } from './weekPlan.ts'

/** The lowest whole rating the coach does not read as easy (`effort.low` of `data/coach-bands.json`). */
const EASIEST_NOT_EASY = Math.floor(EFFORT_LOW) + 1

// A four-week block, 2026-06-01 to 2026-06-28; week 2 starts 2026-06-08. Each workout plans 2 exercises.
const SCHEDULE: Schedule = {
  title: 'Workout 8',
  from_date: '2026-06-01',
  to_date: '2026-06-28',
  days: ['Upper', 'Lower'].map((title) => ({
    title,
    exercises: [
      {
        name: `${title} main`,
        prescription: '4 / 6',
        rest: '120s',
        sets: 4,
        swapOptions: [{ name: `${title} alt`, prescription: '3 / 8', rest: '90s', sets: 3 }],
      },
      { name: `${title} second`, prescription: '3 / 10', rest: '90s' },
      { name: `${title} third`, prescription: '2 / 12', rest: '60s' },
    ].slice(0, title === 'Upper' ? 3 : 2),
  })),
}

let nextId = 1
/** A session of `day` logged at noon UTC on `date`, with `done` exercises completed. */
const s = (date: string, effort: number | null, done = 2, day = 'Lower'): SessionRow => ({
  id: nextId++,
  workout: 'Workout 8',
  day,
  duration_seconds: 3600,
  logged_at: `${date}T12:00:00.000Z`,
  effort,
  user_id: 'u',
  exercise_end_at: null,
  exercises_done: ['a', 'b', 'c'].slice(0, done),
})
const week = (n: number, deload = false): BlockWeek => ({
  week: n,
  weeks: 4,
  deload,
  setsMultiplier: 1,
})

test('weekAdjustment: each branch and boundary', () => {
  const cases: {
    name: string
    week: BlockWeek | null
    sessions: SessionRow[]
    want: WeekAdjustment
  }[] = [
    {
      name: 'outside the block',
      week: null,
      sessions: [s('2026-06-08', 5), s('2026-06-09', 5)],
      want: 'none',
    },
    {
      name: 'week 1 has no week before it',
      week: week(1),
      sessions: [s('2026-06-02', 5), s('2026-06-03', 5)],
      want: 'none',
    },
    {
      name: 'the deload week',
      week: week(4, true),
      sessions: [s('2026-06-16', 5), s('2026-06-17', 5)],
      want: 'none',
    },
    {
      name: 'one workout last week is too few',
      week: week(2),
      sessions: [s('2026-06-02', 5)],
      want: 'none',
    },
    {
      name: 'a workout of this week does not count',
      week: week(2),
      sessions: [s('2026-06-02', 5), s('2026-06-08', 5)],
      want: 'none',
    },
    {
      name: 'another block does not count',
      week: week(2),
      sessions: [s('2026-06-02', 5), { ...s('2026-06-03', 5), workout: 'Workout 7' }],
      want: 'none',
    },
    {
      name: 'most workouts hard (Hard and Max)',
      week: week(2),
      sessions: [s('2026-06-02', 4), s('2026-06-03', 5), s('2026-06-04', 3)],
      want: 'fewer',
    },
    {
      name: 'exactly half hard is not most',
      week: week(2),
      sessions: [s('2026-06-02', 4), s('2026-06-03', 3)],
      want: 'none',
    },
    {
      name: 'completion under the floor (2 of 4 planned)',
      week: week(2),
      sessions: [s('2026-06-02', 3, 1), s('2026-06-03', 3, 1)],
      want: 'unfinished',
    },
    {
      name: 'completion at the floor (7 of 10) is enough',
      week: week(3),
      sessions: [
        s('2026-06-08', 3, 1),
        s('2026-06-09', 3, 2),
        s('2026-06-10', 3, 1),
        s('2026-06-11', 3, 2),
        s('2026-06-12', 3, 1),
      ],
      want: 'none',
    },
    {
      name: "every workout easy (at or below the coach's effort.low) and complete",
      week: week(2),
      sessions: [s('2026-06-02', 1), s('2026-06-03', EASIEST_NOT_EASY - 1)],
      want: 'more',
    },
    {
      name: "a workout rated just above the coach's effort.low is not easy",
      week: week(2),
      sessions: [s('2026-06-02', 1), s('2026-06-03', EASIEST_NOT_EASY)],
      want: 'none',
    },
    {
      name: 'easy but one exercise left',
      week: week(2),
      sessions: [s('2026-06-02', 1), s('2026-06-03', 2, 1)],
      want: 'none',
    },
    {
      name: 'easy but one workout unrated',
      week: week(2),
      sessions: [s('2026-06-02', 1), s('2026-06-03', null)],
      want: 'none',
    },
    {
      name: 'workouts that record nothing of what was completed are not unfinished, nor complete',
      week: week(2),
      sessions: [
        { ...s('2026-06-02', 1), exercises_done: null },
        { ...s('2026-06-03', 1), exercises_done: null },
      ],
      want: 'none',
    },
    {
      name: 'a workout not in the block cannot be shown complete',
      week: week(2),
      sessions: [s('2026-06-02', 1), s('2026-06-03', 1, 2, 'Gone')],
      want: 'none',
    },
  ]
  for (const c of cases) {
    assert.equal(
      weekAdjustment({ schedule: SCHEDULE, sessions: c.sessions, week: c.week }),
      c.want,
      c.name,
    )
  }
})

test('applyWeekAdjustment: one set fewer from 3 sets up, never below 2; one more on the first exercise only', () => {
  const sets = (sch: Schedule): (number | undefined)[][] =>
    sch.days.map((d) => d.exercises.map((e) => e.sets))
  const prescriptions = (sch: Schedule): string[] =>
    sch.days.flatMap((d) => d.exercises.map((e) => e.prescription))

  const fewer = applyWeekAdjustment(SCHEDULE, 'fewer')
  assert.deepEqual(prescriptions(fewer), ['3 / 6', '2 / 10', '2 / 12', '3 / 6', '2 / 10'])
  assert.equal(fewer.days[0]?.exercises[0]?.swapOptions?.[0]?.sets, 2)

  const more = applyWeekAdjustment(SCHEDULE, 'more')
  assert.deepEqual(sets(more), [
    [5, undefined, undefined],
    [5, undefined],
  ])
  assert.deepEqual(prescriptions(more), ['5 / 6', '3 / 10', '2 / 12', '5 / 6', '3 / 10'])
  assert.equal(more.days[0]?.exercises[0]?.swapOptions?.[0]?.sets, 4)

  assert.equal(applyWeekAdjustment(SCHEDULE, 'none'), SCHEDULE)
  assert.deepEqual(SCHEDULE.days[0]?.exercises[0]?.sets, 4, 'the saved schedule is never edited')
})

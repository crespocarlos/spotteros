import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { SCHEDULE_VERSION } from '../../../lib/schedule/version.ts'
import { parseSchedule } from './scheduleGuard.ts'

// Shapes real blocks have had: the first generator wrote no ids, numbers or muscles, and some rows
// lack `rest`, hold nulls, or carry a number where text was written.
const legacy = {
  title: 'Workout 27',
  from_date: '2026-11-08',
  to_date: '2026-12-08',
  days: [
    {
      title: 'Upper Body - Chest and Triceps',
      coach_brief: 'Chest is undertrained.',
      exercises: [
        {
          name: 'Incline Dumbbell Bench Press',
          prescription: '4 / 6 to 8',
          rest: '90s',
          machine: 'Adjustable incline bench + Dumbbells',
          cues: null,
          youtube_url: 'https://www.youtube.com/watch?v=x',
        },
        { name: 'Pec Deck', prescription: '3 / 12 to 15' },
      ],
    },
  ],
}

let warn: ReturnType<typeof mock.method>
beforeEach(() => {
  warn = mock.method(console, 'warn', () => {})
})
afterEach(() => mock.restoreAll())

describe('parseSchedule', () => {
  it('accepts a legacy block: a missing rest gets an empty default and nulls stay', () => {
    const res = parseSchedule(structuredClone(legacy))
    assert.equal(res.ok, true)
    if (!res.ok) return
    const [first, second] = res.schedule.days[0]?.exercises ?? []
    assert.equal(first?.cues, null as unknown as undefined)
    assert.equal(second?.rest, '')
    assert.equal(first?.machine, 'Adjustable incline bench + Dumbbells')
  })

  it('repairs malformed optional fields, keeps unknown keys and warns once', () => {
    const bad = structuredClone(legacy) as Record<string, unknown>
    const day0 = (bad.days as { exercises: Record<string, unknown>[] }[])[0]
    if (!day0) throw new Error('expected the legacy fixture to have a first day')
    day0.exercises[0] = {
      name: 'Squat',
      prescription: 5,
      rest: '2m',
      muscle_groups: 'Quads',
      secondary_muscles: [1],
      sets: '4',
      id: 7,
      extra: 'kept',
    }
    bad.deload_weeks = 'week four'
    bad.block_id = 'seven'
    // A multiplier of 0 would scale every exercise to one set: the whole plan is dropped.
    bad.week_plan = [{ week: 4, kind: 'deload', sets_multiplier: 0, load_multiplier: 0.9 }]
    const res = parseSchedule(bad)
    assert.equal(res.ok, true)
    if (!res.ok) return
    const ex = res.schedule.days[0]?.exercises[0] as unknown as Record<string, unknown>
    assert.equal(ex.prescription, '')
    assert.equal(ex.muscle_groups, undefined)
    assert.equal(ex.secondary_muscles, undefined)
    assert.equal(ex.sets, undefined)
    assert.equal(ex.id, undefined)
    assert.equal(ex.extra, 'kept')
    assert.equal(res.schedule.deload_weeks, undefined)
    assert.equal(res.schedule.block_id, undefined)
    assert.equal(res.schedule.week_plan, undefined)
    assert.equal(warn.mock.callCount(), 1)
    parseSchedule(structuredClone(bad))
    assert.equal(warn.mock.callCount(), 1, 'the same repair is reported once')
  })

  it('a valid block comes back untouched and silent', () => {
    const ok = {
      ...structuredClone(legacy),
      block_id: 3,
      deload_weeks: [3, 4],
      adaptations: [{ code: 'x', text: 'y' }],
      week_plan: [{ week: 4, kind: 'deload', sets_multiplier: 0.6, load_multiplier: 0.9 }],
    }
    const res = parseSchedule(ok)
    assert.equal(res.ok, true)
    if (res.ok) assert.deepEqual(res.schedule.deload_weeks, [3, 4])
    if (res.ok) assert.deepEqual(res.schedule.week_plan, ok.week_plan)
    assert.equal(warn.mock.callCount(), 0)
  })

  it('keeps deload weeks of a block longer than four weeks', () => {
    const res = parseSchedule({ ...structuredClone(legacy), deload_weeks: [7, 8] })
    assert.equal(res.ok, true)
    if (res.ok) assert.deepEqual(res.schedule.deload_weeks, [7, 8])
    assert.equal(warn.mock.callCount(), 0)
  })

  it('refuses what the app cannot draw: no title, no days, a day without exercises, an exercise without a name', () => {
    assert.equal(parseSchedule(null).ok, false)
    assert.equal(parseSchedule({ days: [] }).ok, false)
    assert.equal(parseSchedule({ title: 'x' }).ok, false)
    assert.equal(parseSchedule({ title: 'x', days: [{ title: 'd' }] }).ok, false)
    assert.equal(
      parseSchedule({ title: 'x', days: [{ exercises: [{ prescription: '3 / 8' }] }] }).ok,
      false,
    )
    const res = parseSchedule({ title: 'x', days: [{ exercises: [{}] }] })
    assert.equal(res.ok, false)
    if (!res.ok) assert.match(res.message, /not valid/)
  })
})

describe('parseSchedule: schema_version', () => {
  it('reads a block without a version as the legacy shape (0), with no repair', () => {
    const res = parseSchedule(structuredClone(legacy))
    assert.equal(res.ok, true)
    if (res.ok) assert.equal(res.schedule.schema_version, undefined)
  })

  it('reads the current version', () => {
    const res = parseSchedule({ ...structuredClone(legacy), schema_version: SCHEDULE_VERSION })
    assert.equal(res.ok, true)
    if (res.ok) assert.equal(res.schedule.schema_version, SCHEDULE_VERSION)
    assert.equal(warn.mock.callCount(), 0)
  })

  it('refuses a newer version as too new, before the shape check (a newer writer may change any field)', () => {
    for (const value of [
      { ...structuredClone(legacy), schema_version: SCHEDULE_VERSION + 1 },
      { schema_version: SCHEDULE_VERSION + 1, blocks: [] },
    ]) {
      const res = parseSchedule(value)
      assert.equal(res.ok, false)
      if (!res.ok) {
        assert.equal(res.tooNew, true)
        assert.match(res.message, new RegExp(`version ${SCHEDULE_VERSION + 1}`))
      }
    }
  })

  it('drops a version that is not a whole number and reads the block as legacy', () => {
    const res = parseSchedule({ ...structuredClone(legacy), schema_version: '9' })
    assert.equal(res.ok, true)
    if (res.ok) assert.equal(res.schedule.schema_version, undefined)
    assert.equal(warn.mock.callCount(), 1)
  })
})

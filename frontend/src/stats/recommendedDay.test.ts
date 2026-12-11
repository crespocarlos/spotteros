import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { BONUS_TITLES } from '../../../lib/schedule/bonus.ts'
import { isBonusDay, LONG_BREAK_DAYS, recommendedDay } from './recommendedDay.ts'

const day = (title: string) => ({ title })
const schedule = {
  title: 'Workout 7',
  days: [day('Upper A'), day('Lower A'), day('Upper B'), day('Lower B')],
}
const withBonus = { title: 'Workout 7', days: [...schedule.days, day('Bonus')] }

// A local noon, so the local date is the one written whatever zone the test runs in.
const at = (y: number, m: number, d: number, h = 12): string =>
  new Date(y, m - 1, d, h).toISOString()
const session = (dayTitle: string, logged_at: string, workout = 'Workout 7') => ({
  workout,
  day: dayTitle,
  logged_at,
})

describe('recommendedDay', () => {
  it('is day 1 with no sessions at all', () => {
    const r = recommendedDay(schedule, [], '2026-01-10')
    assert.deepEqual(r, {
      index: 0,
      lastDoneDate: null,
      daysSinceLast: null,
      longBreak: false,
      notDoneInBlock: true,
    })
  })

  it('is day 1 when every session belongs to another block', () => {
    const r = recommendedDay(
      schedule,
      [session('Lower A', at(2026, 1, 8), 'Workout 6')],
      '2026-01-10',
    )
    assert.equal(r.index, 0)
    assert.equal(r.notDoneInBlock, true)
  })

  it('ignores a session whose day is not in this block', () => {
    const r = recommendedDay(schedule, [session('Legs', at(2026, 1, 8))], '2026-01-10')
    assert.equal(r.index, 0)
    assert.equal(r.notDoneInBlock, true)
  })

  const table: [string, string, number][] = [
    ['after the first day', 'Upper A', 1],
    ['after the second', 'Lower A', 2],
    ['after the third', 'Upper B', 3],
    ['wraps after the last', 'Lower B', 0],
  ]
  for (const [name, done, want] of table) {
    it(`${name}: next is ${want}`, () => {
      const r = recommendedDay(schedule, [session(done, at(2026, 1, 8))], '2026-01-10')
      assert.equal(r.index, want)
      assert.equal(r.lastDoneDate, '2026-01-08')
      assert.equal(r.daysSinceLast, 2)
      assert.equal(r.longBreak, false)
    })
  }

  it('follows the most recent session by time, not the order of the list', () => {
    const r = recommendedDay(
      schedule,
      [
        session('Upper B', at(2026, 1, 9)),
        session('Upper A', at(2026, 1, 5)),
        session('Lower A', at(2026, 1, 7)),
      ],
      '2026-01-10',
    )
    assert.equal(r.index, 3)
  })

  it('13 days is not a long break, 14 (the same rule as the day status) is, and the next day stays the same', () => {
    const done = [session('Lower A', at(2026, 1, 1))]
    const before = recommendedDay(schedule, done, '2026-01-14')
    assert.equal(before.longBreak, false)
    const edge = recommendedDay(schedule, done, '2026-01-15')
    assert.equal(edge.daysSinceLast, LONG_BREAK_DAYS)
    assert.equal(edge.longBreak, true)
    const long = recommendedDay(schedule, done, '2026-01-20')
    assert.equal(long.daysSinceLast, 19)
    assert.equal(long.longBreak, true)
    assert.equal(long.index, 2)
  })

  it('counts days between local dates: a late evening session is that evening', () => {
    const r = recommendedDay(schedule, [session('Upper A', at(2026, 1, 9, 23))], '2026-01-10')
    assert.equal(r.lastDoneDate, '2026-01-09')
    assert.equal(r.daysSinceLast, 1)
  })

  it('never reports a negative gap when the clock is behind a session', () => {
    const r = recommendedDay(schedule, [session('Upper A', at(2026, 1, 12))], '2026-01-10')
    assert.equal(r.daysSinceLast, 0)
  })

  describe('a bonus day', () => {
    it('is recognised by its title', () => {
      assert.equal(isBonusDay(day('Bonus')), true)
      assert.equal(isBonusDay(day(' bonus day ')), true)
      assert.equal(isBonusDay(day('Upper A')), false)
      assert.equal(isBonusDay(day('Bonus-free')), false)
    })

    it("is recognised in every language the coach writes (BONUS_TITLES, the coach's own words: coach/i18n/i18n.test.ts)", () => {
      for (const title of Object.values(BONUS_TITLES))
        assert.equal(isBonusDay(day(title)), true, title)
      assert.equal(isBonusDay(day('Bônus')), true)
    })

    it('is not a cycle member: after Lower B the next is Upper A, never Bonus', () => {
      const r = recommendedDay(withBonus, [session('Lower B', at(2026, 1, 8))], '2026-01-10')
      assert.equal(r.index, 0)
    })

    it('doing the bonus day does not move the cycle, but it is the last session done', () => {
      const r = recommendedDay(
        withBonus,
        [session('Upper A', at(2026, 1, 6)), session('Bonus', at(2026, 1, 9))],
        '2026-01-10',
      )
      assert.equal(r.index, 1)
      assert.equal(r.lastDoneDate, '2026-01-09')
      assert.equal(r.daysSinceLast, 1)
    })

    it('only a bonus session leaves the cycle at its start', () => {
      const r = recommendedDay(withBonus, [session('Bonus', at(2026, 1, 9))], '2026-01-10')
      assert.equal(r.index, 0)
      assert.equal(r.notDoneInBlock, false)
    })
  })
})

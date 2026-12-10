import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { durationStats, isCountedDuration } from './duration.ts'
import { bucketByMonth, localDay } from './localDay.ts'
import { planStreak, streakWeeks, weeklyTarget } from './weeks.ts'

describe('localDay', () => {
  it('uses the zone, not the UTC date', () => {
    assert.equal(localDay('2026-11-30T23:30:00Z', 'Europe/Madrid'), '2026-12-01')
    assert.equal(localDay('2026-11-30T23:30:00Z', 'UTC'), '2026-11-30')
    assert.equal(localDay('2026-11-01T01:00:00Z', 'America/Bogota'), '2026-10-31')
  })
})

describe('bucketByMonth (audit 5: the UTC month boundary)', () => {
  const rows = [
    { id: 1, logged_at: '2026-11-30T23:30:00Z' }, // 00:30 on 1 Dec in Madrid
    { id: 2, logged_at: '2026-11-15T12:00:00Z' },
  ]
  it('puts 00:30 on 1 December (UTC+1) in December, not November', () => {
    const b = bucketByMonth(rows, 'Europe/Madrid')
    assert.deepEqual(
      b.get('2026-12')?.map((r) => r.id),
      [1],
    )
    assert.deepEqual(
      b.get('2026-11')?.map((r) => r.id),
      [2],
    )
  })
  it('puts 20:00 on 31 October (UTC-5) in October, not November', () => {
    const b = bucketByMonth([{ logged_at: '2026-11-01T01:00:00Z' }], 'America/Bogota')
    assert.equal(b.get('2026-10')?.length, 1)
    assert.equal(b.has('2026-11'), false)
  })
})

describe('weeklyTarget', () => {
  it('counts the block days without the bonus day', () => {
    assert.equal(
      weeklyTarget({ days: [{ title: 'Upper A' }, { title: 'Lower' }, { title: 'Bonus arms' }] }),
      2,
    )
  })
  it('is at least 1', () => {
    assert.equal(weeklyTarget({ days: [] }), 1)
  })
})

describe('streakWeeks (audit 3: Monday-Wednesday-Friday)', () => {
  // 2026-11-02 is a Monday. Ten weeks of Mon, Wed, Fri ending the week of 2026-11-02.
  const mwf: string[] = []
  const start = Date.UTC(2026, 8, 1) // Tue 1 Sep: first Monday is 7 Sep
  for (let w = 0; w < 10; w++) {
    for (const off of [0, 2, 4]) {
      mwf.push(new Date(start + (6 + w * 7 + off) * 86_400_000).toISOString().slice(0, 10))
    }
  }
  const last = mwf[mwf.length - 1] ?? ''
  it('ten weeks of three workouts a week against a target of 3 is a streak of 10', () => {
    assert.equal(last, '2026-11-13')
    assert.equal(streakWeeks(mwf, 3, last), 10)
  })
  it('the week in progress does not break the streak', () => {
    // Monday 16 Nov: nothing done yet this week; the ten finished weeks still count.
    assert.equal(streakWeeks(mwf, 3, '2026-11-16'), 10)
    assert.equal(streakWeeks(mwf, 3, '2026-11-18'), 10)
  })
  it('a finished week below the target ends it', () => {
    assert.equal(streakWeeks(mwf, 3, '2026-11-23'), 0)
  })
  it('a week below the target in the middle ends the count there', () => {
    const missing = mwf.filter((d) => d !== '2026-10-14')
    assert.equal(streakWeeks(missing, 3, last), 4)
  })
  it('two workouts on the same day count once', () => {
    assert.equal(streakWeeks(['2026-11-09', '2026-11-09', '2026-11-09'], 3, '2026-11-12'), 0)
  })
  it('seven days in a row is one week, not seven', () => {
    const days = ['02', '03', '04', '05', '06', '07', '08'].map((d) => `2026-11-${d}`)
    assert.equal(streakWeeks(days, 3, '2026-11-08'), 1)
  })
  it('planStreak reads local days and the block target', () => {
    const sessions = mwf.map((d) => ({ logged_at: `${d}T12:00:00Z` }))
    const schedule = { days: [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'Bonus' }] }
    assert.equal(planStreak(sessions, schedule, last), 10)
  })
})

describe('streakWeeks: target limits and block changes', () => {
  it('a target of 0 or less is a target of 1 and always returns', () => {
    assert.equal(streakWeeks(['2026-11-09', '2026-11-16'], 0, '2026-11-18'), 2)
    assert.equal(streakWeeks([], -3, '2026-11-18'), 0)
    assert.equal(streakWeeks([], Number.NaN, '2026-11-18'), 0)
  })
  it('stops after 520 weeks', () => {
    const days = Array.from({ length: 600 }, (_, i) =>
      new Date(Date.UTC(2026, 10, 16) - i * 7 * 86_400_000).toISOString().slice(0, 10),
    )
    assert.equal(streakWeeks(days, 1, '2026-11-18'), 520)
  })
  it('a block that grew from 3 to 4 days does not break the earlier weeks', () => {
    // Three workouts a week for weeks of 2 and 9 November; the new 4-day block starts 16 November.
    const days = [
      '2026-11-02',
      '2026-11-04',
      '2026-11-06',
      '2026-11-09',
      '2026-11-11',
      '2026-11-13',
    ]
    assert.equal(streakWeeks(days, 4, '2026-11-18', '2026-11-16'), 2)
    assert.equal(streakWeeks(days, 4, '2026-11-18'), 0, 'without the block start the old behaviour')
  })
  it('weeks before the block still need 2 workouts, and never more than the target', () => {
    assert.equal(streakWeeks(['2026-11-09'], 4, '2026-11-18', '2026-11-16'), 0)
    assert.equal(streakWeeks(['2026-11-09'], 1, '2026-11-18', '2026-11-16'), 1)
  })
  it('planStreak passes the block start', () => {
    const sessions = ['2026-11-02', '2026-11-04', '2026-11-09', '2026-11-11'].map((d) => ({
      logged_at: `${d}T12:00:00Z`,
    }))
    const schedule = {
      from_date: '2026-11-16',
      days: [{ title: 'A' }, { title: 'B' }, { title: 'C' }, { title: 'D' }],
    }
    assert.equal(planStreak(sessions, schedule, '2026-11-18'), 2)
  })
  it('a timestamp that is not a date is skipped', () => {
    assert.equal(
      planStreak([{ logged_at: 'garbage' }], { days: [{ title: 'A' }] }, '2026-11-18'),
      0,
    )
    assert.equal(localDay('garbage'), '')
  })
})

describe('durationStats (audit 7: the zero-duration average)', () => {
  it('leaves out 0 and anything above 6 hours', () => {
    const s = durationStats([0, 0, 3000, 3600, 4200, 8 * 3600])
    assert.equal(s.count, 3)
    assert.equal(s.excluded, 3)
    assert.equal(s.medianMinutes, 60)
  })
  it('uses the median, so one long workout does not drag it', () => {
    assert.equal(durationStats([2400, 2700, 3000, 21_000]).medianMinutes, 48)
  })
  it('says null when nothing counts', () => {
    assert.deepEqual(durationStats([0, 0]), {
      count: 0,
      excluded: 2,
      medianMinutes: null,
      meanMinutes: null,
    })
  })
  it('counts exactly 6 hours and not 0', () => {
    assert.equal(isCountedDuration(6 * 3600), true)
    assert.equal(isCountedDuration(0), false)
    assert.equal(isCountedDuration(6 * 3600 + 1), false)
  })
})

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  blockProgress,
  blockWeekCount,
  daysBetween,
  formatDate,
  localDate,
  localToday,
  relativeDay,
} from './dates.ts'

describe('localToday', () => {
  it('reads the local calendar date, not the UTC one', () => {
    // Built from local parts, so the answer holds in whatever zone the test runs in.
    assert.equal(localToday(new Date(2026, 0, 31, 23, 30)), '2026-01-31')
    assert.equal(localToday(new Date(2026, 1, 1, 0, 5)), '2026-02-01')
  })

  it('localDate gives the local date of a stored instant', () => {
    const iso = new Date(2026, 2, 8, 22, 15).toISOString()
    assert.equal(localDate(iso), '2026-03-08')
  })
})

describe('daysBetween', () => {
  const table: [string, string, number][] = [
    ['2026-01-01', '2026-01-01', 0],
    ['2026-01-01', '2026-01-28', 27],
    ['2026-01-31', '2026-02-01', 1],
    ['2026-02-28', '2026-03-01', 1],
    ['2024-02-28', '2024-03-01', 2],
    ['2026-03-07', '2026-03-09', 2],
    ['2026-10-24', '2026-10-26', 2],
    ['2026-01-10', '2026-01-01', -9],
  ]
  for (const [a, b, n] of table) {
    it(`${a} to ${b} is ${n}`, () => assert.equal(daysBetween(a, b), n))
  }
})

describe('blockProgress', () => {
  const from = '2026-01-01'
  const to = '2026-01-28'
  const table: [string, Partial<ReturnType<typeof blockProgress>>][] = [
    ['2025-12-31', { state: 'upcoming', dayNumber: 0, week: 1 }],
    ['2026-01-01', { state: 'active', dayNumber: 1, daysLeft: 27, week: 1 }],
    ['2026-01-07', { dayNumber: 7, week: 1 }],
    ['2026-01-08', { dayNumber: 8, week: 2 }],
    ['2026-01-22', { dayNumber: 22, week: 4, daysLeft: 6 }],
    ['2026-01-28', { state: 'active', dayNumber: 28, daysLeft: 0, week: 4 }],
    ['2026-01-29', { state: 'ended', dayNumber: 29, daysLeft: 0, week: 4 }],
  ]
  for (const [today, want] of table) {
    it(`on ${today}`, () => {
      const got = blockProgress(from, to, today)
      assert.equal(got.totalDays, 28)
      for (const [key, value] of Object.entries(want)) {
        assert.equal(got[key as keyof typeof got], value, key)
      }
    })
  }
})

describe('blockWeekCount mirrors the coach (rounded, under two weeks reads as four)', () => {
  it('28 to 31 days are four weeks', () => {
    for (const days of [28, 29, 30, 31]) assert.equal(blockWeekCount(days), 4)
  })
  it('a one-day placeholder and anything under two weeks read as four', () => {
    for (const days of [1, 7, 10]) assert.equal(blockWeekCount(days), 4)
  })
  it('keeps real lengths', () => {
    assert.equal(blockWeekCount(14), 2)
    assert.equal(blockWeekCount(56), 8)
  })
  it('a 30-day block has week 4 as its last', () => {
    assert.equal(blockProgress('2026-01-01', '2026-01-30', '2026-01-30').week, 4)
  })
})

describe('blockProgress for blocks that are not four weeks', () => {
  it('a 14-day block has two weeks and never reports a third', () => {
    const got = blockProgress('2026-01-01', '2026-01-14', '2026-01-14')
    assert.equal(got.totalDays, 14)
    assert.equal(got.week, 2)
    assert.equal(got.daysLeft, 0)
    assert.equal(blockProgress('2026-01-01', '2026-01-14', '2026-01-08').week, 2)
    assert.equal(blockProgress('2026-01-01', '2026-01-14', '2026-01-07').week, 1)
    assert.deepEqual(
      [
        blockProgress('2026-01-01', '2026-01-14', '2026-01-20').state,
        blockProgress('2026-01-01', '2026-01-14', '2026-01-20').week,
      ],
      ['ended', 2],
    )
  })

  it('a 56-day block reaches week 8 and counts its days left', () => {
    const from = '2026-01-01'
    const to = '2026-02-25'
    assert.equal(blockProgress(from, to, '2026-01-29').week, 5)
    const last = blockProgress(from, to, '2026-02-25')
    assert.equal(last.totalDays, 56)
    assert.equal(last.week, 8)
    assert.equal(last.dayNumber, 56)
    assert.equal(last.daysLeft, 0)
    assert.equal(blockProgress(from, to, '2026-02-12').week, 7)
  })
})

describe('relativeDay', () => {
  const today = '2026-06-30'
  const table: [string | null, string][] = [
    ['2026-06-30', 'today'],
    ['2026-07-02', 'today'],
    ['2026-06-29', 'yesterday'],
    ['2026-06-27', '3 days ago'],
    ['2026-06-17', '13 days ago'],
    ['2026-06-16', '2 weeks ago'],
    ['2026-06-15', '2 weeks ago'],
    ['2026-06-02', '4 weeks ago'],
    ['2026-05-05', '8 weeks ago'],
    ['2026-03-30', '3 months ago'],
    [null, 'never'],
  ]
  for (const [from, want] of table) {
    it(`${from} -> ${want}`, () => assert.equal(relativeDay(from, today), want))
  }
})

describe('formatDate', () => {
  it('writes a stored date as month and day', () => {
    assert.equal(formatDate('2026-06-01'), 'Jun 1')
    assert.equal(formatDate('2026-12-28'), 'Dec 28')
  })
})

// When the next block counts as late: the grace of the daily run, month and year boundaries, and the
// person's own day (`localToday` in the stored zone), not the UTC one.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { localToday } from '../utils/dates.ts'
import { setDayZone } from './localDay.ts'
import { planOverdue } from './planOverdue.ts'

afterEach(() => setDayZone(null))

test('ok while the block runs, due for the daily run, overdue from two days past the last day', () => {
  const cases: [toDate: string, today: string, expected: ReturnType<typeof planOverdue>][] = [
    ['2026-06-28', '2026-06-20', 'ok'],
    ['2026-06-28', '2026-06-27', 'ok'],
    ['2026-06-28', '2026-06-28', 'due'],
    ['2026-06-28', '2026-06-29', 'due'],
    ['2026-06-28', '2026-06-30', 'overdue'],
    ['2026-06-28', '2026-08-15', 'overdue'],
    // Month and year boundaries.
    ['2026-06-30', '2026-07-01', 'due'],
    ['2026-06-30', '2026-07-02', 'overdue'],
    ['2026-02-28', '2026-03-02', 'overdue'],
    ['2026-12-31', '2027-01-01', 'due'],
    ['2026-12-31', '2027-01-02', 'overdue'],
    // A schedule repaired without an end date has no deadline.
    ['', '2026-06-30', 'ok'],
  ]
  for (const [toDate, today, expected] of cases) {
    assert.equal(planOverdue({ to_date: toDate }, today), expected, `${toDate} on ${today}`)
  }
})

test('the same instant is due in Los Angeles and overdue in UTC: the day is the person’s', () => {
  const now = new Date('2026-06-30T02:00:00Z')
  const block = { to_date: '2026-06-28' }
  setDayZone('America/Los_Angeles')
  assert.equal(planOverdue(block, localToday(now)), 'due')
  setDayZone('UTC')
  assert.equal(planOverdue(block, localToday(now)), 'overdue')
})

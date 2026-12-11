// A wall time in a named zone as an instant, across the clock changes.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wallTimeInstant } from './zoneTime.ts'

const wall = (text: string) => {
  const [date = '', time = ''] = text.split(' ')
  const [y = 0, mo = 0, d = 0] = date.split('-').map(Number)
  const [h = 0, mi = 0, s = 0] = time.split(':').map(Number)
  return { y, mo, d, h, mi, s }
}

test('table: wall time and zone to instant', () => {
  const cases: [string, string, string | null][] = [
    ['2024-03-01 08:00:00', 'UTC', '2024-03-01T08:00:00.000Z'],
    ['2024-03-01 08:00:00', 'America/New_York', '2024-03-01T13:00:00.000Z'],
    ['2024-07-01 08:00:00', 'America/New_York', '2024-07-01T12:00:00.000Z'],
    ['2024-07-01 08:00:00', 'Europe/Lisbon', '2024-07-01T07:00:00.000Z'],
    ['2024-03-01 08:00:00', 'Asia/Kolkata', '2024-03-01T02:30:00.000Z'],
    ['2024-03-01 00:30:00', 'Pacific/Auckland', '2024-02-29T11:30:00.000Z'],
    // the day the clocks go forward in New York: 01:59 is EST, 03:00 is EDT, 02:30 does not exist and lands an hour on
    ['2024-03-10 01:59:00', 'America/New_York', '2024-03-10T06:59:00.000Z'],
    ['2024-03-10 03:00:00', 'America/New_York', '2024-03-10T07:00:00.000Z'],
    ['2024-03-10 02:30:00', 'America/New_York', '2024-03-10T07:30:00.000Z'],
    // the day they go back: 01:30 happens twice, the first (EDT) is taken; 02:30 is EST
    ['2024-11-03 01:30:00', 'America/New_York', '2024-11-03T05:30:00.000Z'],
    ['2024-11-03 02:30:00', 'America/New_York', '2024-11-03T07:30:00.000Z'],
    // Europe changes at 01:00 UTC
    ['2024-03-31 03:30:00', 'Europe/Berlin', '2024-03-31T01:30:00.000Z'],
    ['2024-10-27 02:30:00', 'Europe/Berlin', '2024-10-27T00:30:00.000Z'],
    ['2024-02-31 08:00:00', 'UTC', null],
    ['2024-03-01 24:00:00', 'UTC', null],
  ]
  for (const [text, tz, expected] of cases) {
    assert.equal(wallTimeInstant(wall(text), tz)?.toISOString() ?? null, expected, `${text} ${tz}`)
  }
})

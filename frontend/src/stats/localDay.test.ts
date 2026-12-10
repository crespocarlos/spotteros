// The day of an instant in the person's zone: midnight, daylight-saving changes, and the zone the app
// was told to use (`setDayZone`), falling back to the device's zone.
import assert from 'node:assert/strict'
import { afterEach, test } from 'node:test'
import { localToday } from '../utils/dates.ts'
import { bucketByMonth, localDay, setDayZone } from './localDay.ts'

afterEach(() => setDayZone(null))

test('the same instant is a different day in Lisbon, New York, Auckland and a zone without daylight saving', () => {
  const late = '2026-11-30T23:30:00Z'
  assert.equal(localDay(late, 'Europe/Lisbon'), '2026-11-30')
  assert.equal(localDay(late, 'America/New_York'), '2026-11-30')
  assert.equal(localDay(late, 'Pacific/Auckland'), '2026-12-01')
  assert.equal(localDay(late, 'Asia/Kolkata'), '2026-12-01')
  const early = '2026-12-01T00:30:00Z'
  assert.equal(localDay(early, 'America/New_York'), '2026-11-30')
  assert.equal(localDay(early, 'Europe/Lisbon'), '2026-12-01')
})

test('daylight-saving changes move the midnight', () => {
  assert.equal(localDay('2027-03-27T23:30:00Z', 'Europe/Lisbon'), '2027-03-27')
  assert.equal(
    localDay('2027-03-28T23:30:00Z', 'Europe/Lisbon'),
    '2027-03-29',
    'Lisbon is UTC+1 from 28 March',
  )
  assert.equal(
    localDay('2026-11-02T04:30:00Z', 'America/New_York'),
    '2026-11-01',
    'New York is back on UTC-5',
  )
  assert.equal(localDay('2026-11-02T05:30:00Z', 'America/New_York'), '2026-11-02')
  assert.equal(localDay('2026-09-26T12:30:00Z', 'Pacific/Auckland'), '2026-09-27')
  assert.equal(
    localDay('2026-09-27T10:59:00Z', 'Pacific/Auckland'),
    '2026-09-27',
    'UTC+13 after the change',
  )
  assert.equal(localDay('2026-09-27T11:00:00Z', 'Pacific/Auckland'), '2026-09-28')
})

test('the zone set for the app is the default for every day and month bucket, and null goes back to the device', () => {
  const at = '2026-10-31T23:30:00Z'
  const device = localDay(at)
  setDayZone('Pacific/Auckland')
  assert.equal(localDay(at), '2026-11-01')
  assert.equal(localDay(at, 'America/New_York'), '2026-10-31', 'an explicit zone still wins')
  assert.deepEqual([...bucketByMonth([{ logged_at: at }]).keys()], ['2026-11'])
  assert.equal(localToday(new Date(at)), '2026-11-01', 'today follows the same zone')
  setDayZone(null)
  assert.equal(localDay(at), device)
  assert.equal(localToday(new Date(at)), device)
})

test('a bad timestamp is still an empty day', () => {
  assert.equal(localDay('not a date', 'Europe/Lisbon'), '')
})

// History and the heatmap count their days from the zone the server holds, like Today and the streak.
import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import { setDayZone } from '../stats/localDay.ts'
import { buildCompactGrid, buildMonthGrid, toDateStr, todayDate } from './statsUtils.ts'

afterEach(() => {
  setDayZone(null)
  mock.timers.reset()
})

const at = (iso: string): void => mock.timers.enable({ apis: ['Date'], now: new Date(iso) })

test('today is the day in the stored zone, not the clock of the device', () => {
  at('2026-11-30T23:30:00Z')
  setDayZone('Pacific/Auckland')
  assert.equal(toDateStr(todayDate()), '2026-12-01')
  setDayZone('America/New_York')
  assert.equal(toDateStr(todayDate()), '2026-11-30')
})

test('the month calendar highlights that day, and the heatmap ends on it', () => {
  at('2026-11-30T23:30:00Z')
  setDayZone('Pacific/Auckland')
  const dec = buildMonthGrid(new Set(), 2026, 11)
  assert.equal(dec.rows.flat().find((c) => c.isToday)?.dateStr, '2026-12-01')
  const nov = buildMonthGrid(new Set(), 2026, 10)
  assert.equal(
    nov.rows.flat().find((c) => c.isToday),
    undefined,
  )
  const days = buildCompactGrid()
    .flat()
    .filter((d): d is string => d !== null)
  assert.equal(days.at(-1), '2026-12-01')
})

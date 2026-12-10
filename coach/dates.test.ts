import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays, isTimeZone, storedBlockWeeks, todayIn } from './dates.ts';

test('storedBlockWeeks reads a block length from its own dates and falls back to 4 for dates that are not a block', () => {
  assert.equal(storedBlockWeeks('2026-10-19', '2026-11-15'), 4);
  assert.equal(storedBlockWeeks('2026-10-19', '2026-11-01'), 2);
  assert.equal(storedBlockWeeks('2026-10-19', '2026-12-13'), 8);
  assert.equal(storedBlockWeeks('2026-10-19', '2026-10-19'), 4, 'a one-day placeholder row');
  assert.equal(storedBlockWeeks('2026-10-19', 'soon'), 4);
});

test('addDays crosses month ends and a leap day, and rejects a non-date', () => {
  assert.equal(addDays('2028-02-15', 27), '2028-03-13');
  assert.equal(addDays('2026-12-15', 27), '2027-01-11');
  assert.throws(() => addDays('2026-13-01', 1), /not a date/);
});

const at = (iso: string) => new Date(iso);

test('todayIn reads an instant on the calendar of the zone, and UTC when the zone is unset or unknown', () => {
  const now = at('2026-12-01T00:30:00Z');
  assert.equal(todayIn(null, now), '2026-12-01');
  assert.equal(todayIn(undefined, now), '2026-12-01');
  assert.equal(todayIn('UTC', now), '2026-12-01');
  assert.equal(todayIn('Mars/Olympus', now), '2026-12-01', 'an unknown zone counts as UTC instead of throwing');
  assert.equal(todayIn('', now), '2026-12-01');
});

test('around midnight: the same instant is a different day in Lisbon, New York, Auckland and a zone without daylight saving', () => {
  // 23:30 UTC on 30 November: already 1 December in Auckland (UTC+13 in summer), still 30 November in New York (UTC-5)
  const late = at('2026-11-30T23:30:00Z');
  assert.equal(todayIn('Europe/Lisbon', late), '2026-11-30', 'Lisbon is UTC+0 in winter');
  assert.equal(todayIn('America/New_York', late), '2026-11-30');
  assert.equal(todayIn('Pacific/Auckland', late), '2026-12-01');
  assert.equal(todayIn('Asia/Kolkata', late), '2026-12-01', 'UTC+5:30, no daylight saving');
  // 00:30 UTC on 1 December: still 30 November in New York, the evening before
  const early = at('2026-12-01T00:30:00Z');
  assert.equal(todayIn('America/New_York', early), '2026-11-30');
  assert.equal(todayIn('Europe/Lisbon', early), '2026-12-01');
  assert.equal(todayIn('Pacific/Auckland', early), '2026-12-01');
  assert.equal(todayIn('Asia/Kolkata', at('2026-12-01T18:29:59Z')), '2026-12-01');
  assert.equal(todayIn('Asia/Kolkata', at('2026-12-01T18:30:00Z')), '2026-12-02');
});

test('daylight-saving changes move the midnight, not the date arithmetic', () => {
  // Lisbon summer time starts on 2027-03-28 (01:00 UTC): 23:30 UTC on 27 March is 27 March in Lisbon, 23:30 UTC on 28 March is 29 March (UTC+1)
  assert.equal(todayIn('Europe/Lisbon', at('2027-03-27T23:30:00Z')), '2027-03-27');
  assert.equal(todayIn('Europe/Lisbon', at('2027-03-28T23:30:00Z')), '2027-03-29');
  // New York ends summer time on 2026-11-01 (06:00 UTC): 04:30 UTC on 1 Nov is 00:30 EDT (still 1 Nov), 04:30 UTC on 2 Nov is 23:30 EST on 1 Nov
  assert.equal(todayIn('America/New_York', at('2026-11-01T04:30:00Z')), '2026-11-01');
  assert.equal(todayIn('America/New_York', at('2026-11-02T04:30:00Z')), '2026-11-01');
  assert.equal(todayIn('America/New_York', at('2026-11-02T05:30:00Z')), '2026-11-02');
  // Auckland starts summer time at 14:00 UTC on 26 Sep 2026 (02:00 local on the 27th): before it the zone is UTC+12, after it UTC+13
  assert.equal(todayIn('Pacific/Auckland', at('2026-09-26T11:30:00Z')), '2026-09-26');
  assert.equal(todayIn('Pacific/Auckland', at('2026-09-26T12:30:00Z')), '2026-09-27');
  assert.equal(todayIn('Pacific/Auckland', at('2026-09-27T10:59:00Z')), '2026-09-27', 'after the change the zone is UTC+13: 10:59 UTC is 23:59');
  assert.equal(todayIn('Pacific/Auckland', at('2026-09-27T11:00:00Z')), '2026-09-28');
});

test('isTimeZone accepts IANA names and rejects other text', () => {
  assert.ok(isTimeZone('Europe/Lisbon'));
  assert.ok(isTimeZone('UTC'));
  assert.ok(!isTimeZone('Not/AZone'));
  assert.ok(!isTimeZone(''));
  assert.ok(!isTimeZone(null));
});

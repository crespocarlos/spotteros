import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDays } from './days.ts';

test('addDays crosses month ends and a leap day, and rejects a non-date', () => {
  assert.equal(addDays('2028-02-15', 27), '2028-03-13');
  assert.equal(addDays('2026-12-15', 27), '2027-01-11');
  assert.throws(() => addDays('2026-13-01', 1), /not a date/);
});

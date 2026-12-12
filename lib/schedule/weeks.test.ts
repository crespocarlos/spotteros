import assert from 'node:assert/strict';
import { describe, it, test } from 'node:test';
import { blockWeekCount, storedBlockWeeks } from './weeks.ts';

test('storedBlockWeeks reads a block length from its own dates and falls back to 4 for dates that are not a block', () => {
  assert.equal(storedBlockWeeks('2026-10-19', '2026-11-15'), 4);
  assert.equal(storedBlockWeeks('2026-10-19', '2026-11-01'), 2);
  assert.equal(storedBlockWeeks('2026-10-19', '2026-12-13'), 8);
  assert.equal(storedBlockWeeks('2026-10-19', '2026-10-19'), 4, 'a one-day placeholder row');
  assert.equal(storedBlockWeeks('2026-10-19', 'soon'), 4);
});

describe('blockWeekCount (rounded, under two weeks reads as four)', () => {
  it('28 to 31 days are four weeks', () => {
    for (const days of [28, 29, 30, 31]) assert.equal(blockWeekCount(days), 4);
  });
  it('a one-day placeholder and anything under two weeks read as four', () => {
    for (const days of [1, 7, 10]) assert.equal(blockWeekCount(days), 4);
  });
  it('keeps real lengths', () => {
    assert.equal(blockWeekCount(14), 2);
    assert.equal(blockWeekCount(56), 8);
  });
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { epley } from './e1rm.ts';

test('uses Epley: weight times 1 + reps / 30, the weight itself for a single', () => {
  assert.equal(epley(100, 1), 100);
  assert.equal(epley(100, 10), 100 * (1 + 10 / 30));
});

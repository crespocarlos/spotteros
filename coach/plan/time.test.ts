import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Role, Slot } from '../types.ts';
import { estimateMinutes, slotMinutes, trimToBudget } from './time.ts';

function slot(i: number, role: Role, sets: number, restSeconds: number): Slot {
  return { slot: i, role, pattern: 'x', sets, repMin: 8, repMax: 10, restSeconds, rotation: 'rotate' };
}

test('worked example: 4 sets of a main lift with 150 s rest', () => {
  // (4 * (40 + 150) + 60) / 60 = 13.666...
  assert.ok(Math.abs(slotMinutes(slot(0, 'main', 4, 150)) - 820 / 60) < 1e-9);
});

test('isolation and core work 30 s per set', () => {
  assert.ok(Math.abs(slotMinutes(slot(0, 'isolation', 3, 50)) - (3 * 80 + 60) / 60) < 1e-9);
  assert.ok(Math.abs(slotMinutes(slot(0, 'core', 2, 40)) - (2 * 70 + 60) / 60) < 1e-9);
});

const day = (): Slot[] => [
  slot(0, 'main', 4, 150),
  slot(1, 'secondary', 3, 105),
  slot(2, 'accessory', 3, 75),
  slot(3, 'isolation', 3, 50),
  slot(4, 'isolation', 3, 50),
  slot(5, 'core', 2, 40),
  slot(6, 'core', 2, 40),
];

test('a day that fits is returned unchanged (as a copy)', () => {
  const input = day();
  const out = trimToBudget(input, 999);
  assert.deepEqual(out, input);
  assert.notEqual(out[0], input[0]);
});

test('trim order: isolation sets first, last slot first, stops as soon as it fits', () => {
  const input = day();
  const total = estimateMinutes(input);
  const one = trimToBudget(input, total - 0.1);
  assert.equal(one[4]?.sets, 2);
  assert.equal(one[3]?.sets, 3);
  assert.equal(one[2]?.sets, 3);
});

test('after isolation sets reach 2, accessory sets come off next, down to 2, and nothing is dropped yet', () => {
  const input = day();
  // Isolation sets (80 s each) come off first; the accessory set (115 s) only once those are at 2.
  const afterIsolation = trimToBudget(input, estimateMinutes(input) - 1.5);
  assert.deepEqual(
    afterIsolation.filter((s) => s.role === 'isolation').map((s) => s.sets),
    [2, 2],
  );
  assert.equal(afterIsolation.find((s) => s.role === 'accessory')?.sets, 3);

  const target = estimateMinutes(input) - 3;
  const afterAccessory = trimToBudget(input, target);
  assert.equal(afterAccessory.find((s) => s.role === 'accessory')?.sets, 2);
  assert.equal(afterAccessory.filter((s) => s.role === 'isolation').length, 2);
  assert.ok(estimateMinutes(afterAccessory) <= target);
});

test('then isolation slots are dropped, last first, while the accessory keeps its 2 sets', () => {
  const input = day();
  const floor = estimateMinutes(input.map((s) => (s.role === 'isolation' || s.role === 'accessory' ? { ...s, sets: 2 } : s)));
  const oneDropped = trimToBudget(input, floor - 0.5);
  assert.deepEqual(oneDropped.filter((s) => s.role === 'isolation').length, 1);
  assert.equal(oneDropped.find((s) => s.role === 'accessory')?.sets, 2);
  const bothDropped = trimToBudget(input, floor - 5);
  assert.equal(bothDropped.filter((s) => s.role === 'isolation').length, 0);
  assert.equal(bothDropped.find((s) => s.role === 'accessory')?.sets, 2);
});

test('the accessory slot is dropped only when nothing else is left to trim', () => {
  const input = day();
  const withoutIsolation = input.filter((s) => s.role !== 'isolation').map((s) => (s.role === 'accessory' ? { ...s, sets: 2 } : s));
  const protectedOnly = estimateMinutes(withoutIsolation.filter((s) => s.role !== 'accessory'));
  const out = trimToBudget(input, protectedOnly + 0.1);
  assert.equal(
    out.some((s) => s.role === 'accessory'),
    false,
  );
  assert.deepEqual(
    out.map((s) => s.role),
    ['main', 'secondary', 'core', 'core'],
  );
});

test('main, secondary and core are never removed or shortened; slots renumber from 0', () => {
  const out = trimToBudget(day(), 1);
  assert.deepEqual(
    out.map((s) => s.role),
    ['main', 'secondary', 'core', 'core'],
  );
  assert.deepEqual(
    out.map((s) => s.slot),
    [0, 1, 2, 3],
  );
  assert.equal(out[0]?.sets, 4);
  assert.equal(out[1]?.sets, 3);
});

test('does not mutate its input', () => {
  const input = day();
  const copy = JSON.stringify(input);
  trimToBudget(input, 10);
  assert.equal(JSON.stringify(input), copy);
});

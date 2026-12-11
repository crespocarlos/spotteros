import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { parsePrescription, parseRestSeconds, resolveExerciseId } from './legacy.ts';

const bank = loadBank();

test('parsePrescription', () => {
  assert.deepEqual(parsePrescription('4 / 6 to 8'), { sets: 4, repMin: 6, repMax: 8 });
  assert.deepEqual(parsePrescription('3 / 12'), { sets: 3, repMin: 12, repMax: 12 });
  assert.deepEqual(parsePrescription('2 + D / 8'), { sets: 2, repMin: 8, repMax: 8 });
  assert.deepEqual(parsePrescription('3 / máximo'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('4 / max'), { sets: 4, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('3 / 10 back and forth'), { sets: 3, repMin: 10, repMax: 10 });
  assert.deepEqual(parsePrescription('3 / 20 seconds each side'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('3 / 30s'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('whatever'), { sets: 3, repMin: null, repMax: null });
  assert.deepEqual(parsePrescription('5'), { sets: 5, repMin: null, repMax: null });
});

test('parseRestSeconds', () => {
  assert.equal(parseRestSeconds('90s'), 90);
  assert.equal(parseRestSeconds('2 min'), 120);
  assert.equal(parseRestSeconds(''), null);
});

test('resolveExerciseId matches names and aliases ignoring case and punctuation', () => {
  assert.equal(resolveExerciseId(bank, 'Smith Machine Squat'), 'smith-machine-squat');
  assert.equal(resolveExerciseId(bank, 'smith machine  squat'), 'smith-machine-squat');
  assert.ok(resolveExerciseId(bank, 'Push-ups'));
  assert.equal(resolveExerciseId(bank, 'Definitely Not An Exercise'), null);
});

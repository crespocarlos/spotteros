import assert from 'node:assert/strict';
import { test } from 'node:test';
import vocab from '../scripts/exercises/vocab.ts';
import { loadBank, patternMuscles, patternsFor } from './bank.ts';

const muscles = patternMuscles(loadBank());

test('every pattern is present with a primary muscle', () => {
  for (const p of vocab.PATTERNS) {
    assert.ok(muscles[p], p);
    assert.ok(muscles[p].primary, `${p} has a primary`);
  }
});

test('known results from the real bank', () => {
  assert.equal(muscles['horizontal-push']?.primary, 'Chest');
  assert.equal(muscles.squat?.primary, 'Quads');
  assert.equal(muscles['core-flexion']?.primary, 'Abs');
  assert.equal(muscles.hinge?.primary, 'Glutes');
  assert.ok(muscles.hinge?.secondary.includes('Hamstrings'));
});

test('a pattern primary is never repeated as its own secondary', () => {
  for (const [p, m] of Object.entries(muscles)) assert.ok(!m.secondary.includes(m.primary), p);
});

test('patternsFor lists patterns in PATTERNS order', () => {
  const list = patternsFor('Chest', muscles);
  assert.ok(list.includes('horizontal-push'));
  const order = vocab.PATTERNS;
  assert.deepEqual(
    list,
    [...list].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
  );
});

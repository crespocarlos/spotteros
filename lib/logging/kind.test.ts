import assert from 'node:assert/strict';
import { test } from 'node:test';
import bank from '../../data/exercises.json' with { type: 'json' };
import { loggingKind, TIMED_EXERCISE_IDS } from './kind.ts';

const kindOf = (name: string) => {
  const entry = bank.find((e) => e.name.toLowerCase() === name.toLowerCase());
  assert.ok(entry, `${name} is in the bank`);
  return loggingKind({ equipment: entry.equipment, id: entry.id });
};

test('the bodyweight and timed exercises the owner named are classified by the bank', () => {
  for (const name of ['Ab Wheel Rollout with Support', 'Back Extension', 'Push-up', 'Pull-up', 'Decline Sit-up', 'GHD Sit-up', 'Jackknife Sit-up']) {
    assert.equal(kindOf(name), 'reps', name);
  }
  assert.equal(kindOf('Plank'), 'time');
  assert.equal(kindOf('Flat Barbell Bench Press'), 'weight_reps');
  assert.equal(kindOf('Flat Dumbbell Bench Press'), 'weight_reps');
});

test('every bank exercise gets a kind; the counts are pinned', () => {
  const counts = { weight_reps: 0, reps: 0, time: 0 };
  for (const e of bank) counts[loggingKind({ equipment: e.equipment, id: e.id })] += 1;
  assert.equal(counts.weight_reps + counts.reps + counts.time, bank.length);
  assert.equal(counts.time, TIMED_EXERCISE_IDS.length);
  assert.ok(counts.reps > 20 && counts.weight_reps > 100, JSON.stringify(counts));
  console.log('logging kinds in the bank', counts);
});

test('timed ids exist in the bank, and a duration prescription is timed', () => {
  for (const id of TIMED_EXERCISE_IDS)
    assert.ok(
      bank.some((e) => e.id === id),
      id,
    );
  assert.equal(loggingKind({ prescription: '3 / 30 seconds' }), 'time');
  assert.equal(loggingKind({ prescription: '2 / 1 min' }), 'time');
  assert.equal(loggingKind({ prescription: '3 / 10 to 12' }), 'weight_reps');
  assert.equal(loggingKind({ equipment: [], prescription: '3 / 12' }), 'reps');
  assert.equal(loggingKind({ id: 'x' }), 'weight_reps', 'unknown equipment is not bodyweight');
});

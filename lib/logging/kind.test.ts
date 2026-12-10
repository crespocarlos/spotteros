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

test('timed ids exist in the bank and are logged as time, and a duration prescription is timed', () => {
  for (const id of TIMED_EXERCISE_IDS) {
    const entry = bank.find((e) => e.id === id);
    assert.ok(entry, id);
    assert.equal(loggingKind({ equipment: entry.equipment, id }), 'time', id);
  }
  assert.equal(loggingKind({ prescription: '3 / 30 seconds' }), 'time');
  assert.equal(loggingKind({ prescription: '2 / 1 min' }), 'time');
  assert.equal(loggingKind({ prescription: '3 / 10 to 12' }), 'weight_reps');
  assert.equal(loggingKind({ equipment: [], prescription: '3 / 12' }), 'reps');
  assert.equal(loggingKind({ id: 'x' }), 'weight_reps', 'unknown equipment is not bodyweight');
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASE_BANDS, bandsFor, blockWeeks, fallbackOnlyMode, timeBudgetMinutes } from './config.ts';

test('COACH_BLOCK_WEEKS: unset or empty is 4, 2 to 8 are taken, anything else is an error that names the variable', () => {
  assert.equal(blockWeeks(undefined), 4);
  assert.equal(blockWeeks(''), 4);
  assert.equal(blockWeeks('  '), 4);
  assert.equal(blockWeeks('6'), 6);
  assert.equal(blockWeeks(' 5 '), 5);
  assert.equal(blockWeeks('2'), 2);
  assert.equal(blockWeeks('8'), 8);
  for (const bad of ['1', '9', '0', '-3', 'abc', '4.5', '4 weeks']) {
    assert.throws(() => blockWeeks(bad), /COACH_BLOCK_WEEKS must be a whole number from 2 to 8/, bad);
  }
});

test('COACH_TIME_BUDGET_MINUTES: unset or empty is 25, 10 to 28 are taken, anything else is an error that names the variable', () => {
  for (const [value, minutes] of [
    [undefined, 25],
    ['', 25],
    [' 20 ', 20],
    ['10', 10],
    ['28', 28],
  ] as const) {
    assert.equal(timeBudgetMinutes(value), minutes, String(value));
  }
  for (const bad of ['9', '29', '120', '0', '-20', 'abc', '25.5', '25m']) {
    assert.throws(() => timeBudgetMinutes(bad), /COACH_TIME_BUDGET_MINUTES must be a whole number from 10 to 28/, bad);
  }
});

test('COACH_FALLBACK_ONLY: only true turns it on; unset, empty and false leave it off; anything else is an error that names the variable', () => {
  for (const [value, on] of [
    [undefined, false],
    ['', false],
    ['false', false],
    [' FALSE ', false],
    ['true', true],
    [' True ', true],
  ] as const) {
    assert.equal(fallbackOnlyMode(value), on, String(value));
  }
  for (const bad of ['1', 'yes', 'on', 'ture']) {
    assert.throws(() => fallbackOnlyMode(bad), /COACH_FALLBACK_ONLY must be true or false/, bad);
  }
});

test('intermediate bands equal the base table', () => {
  assert.deepEqual(bandsFor({ experience: 'intermediate', goal: 'hypertrophy' }), BASE_BANDS);
});

test('beginner is 0.6 times and advanced 1.2 times, rounded', () => {
  const b = bandsFor({ experience: 'beginner', goal: 'hypertrophy' });
  assert.deepEqual(b.Chest, { min: 6, max: 10 });
  const a = bandsFor({ experience: 'advanced', goal: 'hypertrophy' });
  assert.deepEqual(a.Chest, { min: 12, max: 19 });
});

test('Abs and Calves are never scaled', () => {
  for (const experience of ['beginner', 'advanced'] as const) {
    const b = bandsFor({ experience, goal: 'maintenance' });
    assert.deepEqual(b.Abs, BASE_BANDS.Abs);
    assert.deepEqual(b.Calves, BASE_BANDS.Calves);
  }
});

test('maintenance multiplies by 0.7 before the experience multiplier', () => {
  assert.deepEqual(bandsFor({ experience: 'intermediate', goal: 'maintenance' }).Chest, {
    min: 7,
    max: 11,
  });
  assert.deepEqual(bandsFor({ experience: 'beginner', goal: 'maintenance' }).Chest, {
    min: 4,
    max: 7,
  });
});

test('the bands and thresholds come from data/coach-bands.json', async () => {
  const json = (await import('../data/coach-bands.json', { with: { type: 'json' } })).default;
  const { ADHERENCE_FLOOR, BAND_GROUPS, GROUP_MUSCLES, HIGH_EFFORT, LOW_EFFORT, SKIP_MIN_WORKOUTS, SKIP_RATE_LIMIT } = await import('./config.ts');
  assert.deepEqual(BASE_BANDS, json.volume.groups);
  assert.deepEqual(Object.keys(json.volume.groups), [...BAND_GROUPS], 'the file lists the groups the planner knows, in order');
  assert.deepEqual(GROUP_MUSCLES, json.volume.groupMuscles);
  assert.equal(ADHERENCE_FLOOR, json.adherence.floor);
  assert.equal(HIGH_EFFORT, json.effort.high);
  assert.equal(LOW_EFFORT, json.effort.low);
  assert.equal(SKIP_RATE_LIMIT, json.skips.rateLimit);
  assert.equal(SKIP_MIN_WORKOUTS, json.skips.minWorkouts);
  assert.equal(SKIP_MIN_WORKOUTS, 4);
});

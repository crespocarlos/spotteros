import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GOAL_REPS, GOAL_REST } from '../config.ts';
import { blockDates, deloadSets, nextPhase, repRange, restSeconds, weekPlan } from './phase.ts';

test('nextPhase cycles volume, intensity, variation', () => {
  assert.equal(nextPhase(null), 'volume');
  assert.equal(nextPhase(undefined), 'volume');
  assert.equal(nextPhase('volume'), 'intensity');
  assert.equal(nextPhase('intensity'), 'variation');
  assert.equal(nextPhase('variation'), 'volume');
});

test('repRange returns a copy', () => {
  const r = repRange('main', 'volume');
  r[0] = 99;
  assert.deepEqual(repRange('main', 'volume'), [6, 8]);
});

test('four weeks, the fourth a deload', () => {
  const w = weekPlan();
  assert.equal(w.length, 4);
  assert.deepEqual(
    w.map((x) => x.kind),
    ['build', 'build', 'build', 'deload'],
  );
  assert.equal(w[3]?.setsMultiplier, 0.6);
  assert.equal(w[3]?.loadMultiplier, 0.9);
});

test('deload sets round up with a minimum of 1', () => {
  assert.equal(deloadSets(4), 3);
  assert.equal(deloadSets(3), 2);
  assert.equal(deloadSets(2), 2);
  assert.equal(deloadSets(1), 1);
  assert.equal(deloadSets(5), 3);
});

test('the last week is the deload whatever the length, and the build weeks come before it', () => {
  for (const weeks of [2, 4, 8]) {
    const w = weekPlan(weeks);
    assert.deepEqual(
      w.map((x) => x.week),
      Array.from({ length: weeks }, (_, i) => i + 1),
    );
    assert.deepEqual(
      w.filter((x) => x.kind === 'deload').map((x) => x.week),
      [weeks],
      `${weeks} weeks`,
    );
    assert.ok(w.slice(0, -1).every((x) => x.kind === 'build' && x.setsMultiplier === 1 && x.loadMultiplier === 1));
    assert.equal(w[weeks - 1]?.setsMultiplier, 0.6);
  }
});

test('blockDates runs weeks x 7 days, both ends inclusive', () => {
  assert.deepEqual(blockDates('2026-12-01', 2), { from_date: '2026-12-01', to_date: '2026-12-14' });
  assert.deepEqual(blockDates('2026-12-01', 8), { from_date: '2026-12-01', to_date: '2027-01-25' });
  assert.deepEqual(blockDates('2026-12-01', 4), blockDates('2026-12-01'));
});

test('blockDates spans 28 days inclusive', () => {
  assert.deepEqual(blockDates('2026-12-01'), { from_date: '2026-12-01', to_date: '2026-12-28' });
  assert.deepEqual(blockDates('2027-02-10'), { from_date: '2027-02-10', to_date: '2027-03-09' });
  assert.throws(() => blockDates('12/01/2026'), /bad date/);
  assert.throws(() => blockDates('2026-02-30'), /bad date/);
  assert.throws(() => blockDates('2026-13-01'), /bad date/);
  assert.equal(blockDates('2028-02-29').to_date, '2028-03-27');
});

test('rep ranges and rest follow the goal: strength is heavier and rests longer, fat loss is lighter and shorter', () => {
  assert.deepEqual(repRange('main', 'volume', 'strength'), [4, 6]);
  assert.deepEqual(repRange('main', 'intensity', 'strength'), [2, 5]);
  assert.deepEqual(repRange('main', 'volume', 'hypertrophy'), [6, 10]);
  assert.deepEqual(repRange('main', 'volume', 'fat_loss'), [8, 12]);
  assert.deepEqual(repRange('main', 'volume', 'general_fitness'), repRange('main', 'volume', 'fat_loss'));
  assert.equal(restSeconds('main', 'volume', 'strength'), 180);
  assert.equal(restSeconds('main', 'volume', 'fat_loss'), 90);
  assert.ok(restSeconds('accessory', 'volume', 'strength') > restSeconds('accessory', 'volume', 'fat_loss'));
  assert.deepEqual(repRange('main', 'volume'), repRange('main', 'volume', 'powerbuilding'), 'no goal means the base table');
});

test('every goal has a table for every role, with a range that is ordered and rests that grow with the load', () => {
  for (const goal of Object.keys(GOAL_REPS) as (keyof typeof GOAL_REPS)[]) {
    for (const role of ['main', 'secondary', 'accessory', 'isolation', 'core'] as const) {
      for (const phase of ['default', 'intensity'] as const) {
        const [lo, hi] = GOAL_REPS[goal][role][phase];
        assert.ok(lo >= 1 && lo <= hi, `${goal} ${role} ${phase}`);
        assert.ok(GOAL_REST[goal][role][phase] >= 20);
      }
      assert.ok(GOAL_REST[goal][role].intensity >= GOAL_REST[goal][role].default, `${goal} ${role}: no shorter rest in the heavier phase`);
    }
    assert.ok(GOAL_REST[goal].main.default >= GOAL_REST[goal].isolation.default, `${goal}: main lifts rest at least as long as isolation`);
  }
});

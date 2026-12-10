import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BandGroup } from '../config.ts';
import { BASE_BANDS } from '../config.ts';
import type { PatternMuscles, PlanDay, Role } from '../types.ts';
import { checkVolume, groupVolume, weeklyVolume } from './volume.ts';

const muscles: Record<string, PatternMuscles> = {
  'horizontal-push': { primary: 'Chest', secondary: ['Front-Delts', 'Triceps'] },
  'horizontal-pull': { primary: 'Lats', secondary: ['Upper-Back', 'Biceps'] },
  'rear-delt': { primary: 'Rear-Delts', secondary: ['Upper-Back'] },
  'lateral-delt': { primary: 'Side-Delts', secondary: [] },
};

function day(slots: [string, Role, number][]): PlanDay {
  return {
    index: 0,
    title: 'x',
    kind: 'core',
    estimatedMinutes: 0,
    slots: slots.map(([pattern, role, sets], slot) => ({
      slot,
      role,
      pattern,
      sets,
      repMin: 8,
      repMax: 10,
      restSeconds: 60,
      rotation: 'rotate',
    })),
  };
}

test('primary counts 1 per set and secondary 0.5', () => {
  const v = weeklyVolume([day([['horizontal-push', 'main', 4]])], muscles);
  assert.equal(v.Chest, 4);
  assert.equal(v.Triceps, 2);
  assert.equal(v['Front-Delts'], 2);
});

test('volume adds up across days', () => {
  const v = weeklyVolume([day([['horizontal-push', 'main', 3]]), day([['horizontal-push', 'main', 2]])], muscles);
  assert.equal(v.Chest, 5);
});

test('Back is Lats plus Upper-Back and delts group side plus rear', () => {
  const v = weeklyVolume(
    [
      day([
        ['horizontal-pull', 'secondary', 4],
        ['rear-delt', 'isolation', 2],
        ['lateral-delt', 'isolation', 3],
      ]),
    ],
    muscles,
  );
  const g = groupVolume(v);
  assert.equal(g.Back, 4 + 2 + 1);
  assert.equal(g['Side+Rear-Delts'], 2 + 3);
});

test('checkVolume lists only groups outside their band', () => {
  const groups = Object.fromEntries(Object.entries(BASE_BANDS).map(([k, b]) => [k, (b.min + b.max) / 2])) as Record<BandGroup, number>;
  assert.deepEqual(checkVolume(groups, BASE_BANDS), []);
  groups.Chest = 4;
  groups.Biceps = 20;
  const misses = checkVolume(groups, BASE_BANDS);
  assert.deepEqual(
    misses.map((m) => m.group),
    ['Chest', 'Biceps'],
  );
  assert.deepEqual(misses[0], { group: 'Chest', volume: 4, min: 10, max: 16 });
});

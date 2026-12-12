import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import bank from '../data/exercises.json' with { type: 'json' };
import { normalizeName } from '../lib/catalog/validate.ts';
import legacyNames from './exercises/legacy-names.json' with { type: 'json' };
import { buildExerciseIds, serialize } from './gen-exercise-ids.ts';

const FILE = join(import.meta.dirname, '..', 'frontend', 'src', 'generated', 'exercise-ids.json');

test('the generated file equals what the bank produces (run `npm run gen:exercise-ids` after editing the bank)', () => {
  assert.equal(readFileSync(FILE, 'utf8'), serialize(buildExerciseIds()));
});

test('every bank name, alias and legacy name resolves to its bank id, and every id is reachable', () => {
  const map = JSON.parse(readFileSync(FILE, 'utf8')) as Record<string, string>;
  for (const e of bank) {
    for (const label of [e.name, ...e.aliases]) assert.equal(map[normalizeName(label)], e.id, label);
  }
  for (const name of legacyNames) assert.ok(map[normalizeName(name)], name);
  assert.deepEqual(new Set(Object.values(map)), new Set(bank.map((e) => e.id)));
});

test('a label shared by two exercises, or a legacy name with no match, is an error', () => {
  const a = { id: 'a', name: 'Same', aliases: [] };
  const b = { id: 'b', name: 'S-ame', aliases: [] };
  assert.throws(() => buildExerciseIds([a, b], []), /names both a and b/);
  assert.throws(() => buildExerciseIds([a], ['Nope']), /matches no bank entry/);
  assert.deepEqual(buildExerciseIds([a], ['same']), { same: 'a' });
});

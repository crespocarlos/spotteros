import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// The rules themselves are tested beside them, in lib/catalog/validate.test.ts.
const base = (): Record<string, unknown> => ({
  id: 'incline-db-bench-press',
  name: 'Incline Dumbbell Bench Press',
  aliases: [],
  pattern: 'horizontal-push',
  primary: ['Chest'],
  secondary: ['Front-Delts', 'Triceps'],
  equipment: ['dumbbells', 'adjustable_bench'],
  roles: ['accessory'],
  fatigue: 2,
  unilateral: false,
  variation: ['incline', 'dumbbell'],
  contra: [],
  cues: 'Bench at about 30 degrees. Elbows roughly 45 degrees from the torso. Press without flaring.',
  video_id: null,
});

const VALIDATE = join(import.meta.dirname, 'validate.ts');
const cli = (...args: string[]) => spawnSync(process.execPath, [VALIDATE, ...args], { encoding: 'utf8' });

test('CLI: a bad bank exits 1 and names the entry', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bank-'));
  const file = join(dir, 'bank.json');
  writeFileSync(file, JSON.stringify([{ ...base(), fatigue: 9 }]));
  const result = cli('--bank', file);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /incline-db-bench-press: fatigue/);
});

test('CLI: mistyped coverage flags exit 1 instead of passing', () => {
  for (const args of [
    ['--require-patterns'],
    ['--require-patterns', 'squat', '--min', 'abc'],
    ['--require-patterns', 'squat', '--min', '0'],
    ['--min', '4'],
    ['--require-pattern', 'squat'],
    ['--bogus'],
  ]) {
    assert.equal(cli(...args).status, 1, `expected exit 1 for ${args.join(' ')}`);
  }
});

test('CLI: --require-patterns fails when a pattern has too few entries', () => {
  assert.equal(cli('--require-patterns', 'squat', '--min', '4').status, 0);
  assert.equal(cli('--require-patterns', 'squat', '--min', '999').status, 1);
  assert.equal(cli('--require-patterns', 'not-a-pattern').status, 1);
});

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { normalizeName, validateBank } from './validate.ts';
import vocab from './vocab.ts';

const KEYS = ['dumbbells', 'adjustable_bench', 'barbell', 'trap_bar', 'leg_curl', 'floor_mat', 'treadmill', 'no_equipment'];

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

const errorsFor = (patch: Record<string, unknown>) => validateBank([{ ...base(), ...patch }], KEYS);
const mentions = (errors: string[], field: string, text?: string) =>
  errors.some((e) => e.startsWith('incline-db-bench-press: ') && e.includes(`: ${field}: `) && (text === undefined || e.includes(text)));

test('a minimal valid entry passes', () => {
  assert.deepEqual(validateBank([base()], KEYS), []);
});

test('bodyweight entries may use [] or floor_mat', () => {
  assert.deepEqual(errorsFor({ equipment: [] }), []);
  assert.deepEqual(errorsFor({ equipment: ['floor_mat'] }), []);
});

test('bank must be an array', () => {
  assert.deepEqual(validateBank({}, KEYS), ['bank: not an array']);
});

test('duplicate id is reported', () => {
  const errors = validateBank([base(), { ...base(), name: 'Other', aliases: [] }], KEYS);
  assert.ok(errors.some((e) => e.includes(': id: duplicate id')));
});

test('non-kebab-case id is reported', () => {
  assert.ok(errorsFor({ id: 'Incline_Press' }).some((e) => e.includes(': id: must be kebab-case')));
});

test('unknown pattern, muscle, role and contra tag are reported', () => {
  assert.ok(mentions(errorsFor({ pattern: 'bench' }), 'pattern', 'unknown pattern'));
  assert.ok(mentions(errorsFor({ primary: ['Pecs'] }), 'primary', 'unknown value'));
  assert.ok(mentions(errorsFor({ secondary: ['Shoulders'] }), 'secondary', 'unknown value'));
  assert.ok(mentions(errorsFor({ roles: ['warmup'] }), 'roles', 'unknown value'));
  assert.ok(mentions(errorsFor({ contra: ['spicy'] }), 'contra', 'unknown value'));
});

test('unknown equipment key, cardio key and no_equipment are reported', () => {
  assert.ok(mentions(errorsFor({ equipment: ['jetpack'] }), 'equipment', 'unknown equipment key'));
  assert.ok(mentions(errorsFor({ equipment: ['treadmill'] }), 'equipment', 'cannot be an exercise requirement'));
  assert.ok(mentions(errorsFor({ equipment: ['no_equipment'] }), 'equipment', 'cannot be an exercise requirement'));
});

test('empty primary and empty roles are reported', () => {
  assert.ok(mentions(errorsFor({ primary: [] }), 'primary', 'must not be empty'));
  assert.ok(mentions(errorsFor({ roles: [] }), 'roles', 'must not be empty'));
});

test('duplicate members inside arrays are reported', () => {
  assert.ok(mentions(errorsFor({ primary: ['Chest', 'Chest'] }), 'primary', 'duplicates'));
  assert.ok(mentions(errorsFor({ equipment: ['dumbbells', 'dumbbells'] }), 'equipment', 'duplicates'));
  assert.ok(mentions(errorsFor({ variation: ['incline', 'incline'] }), 'variation', 'duplicates'));
});

test('a muscle in both primary and secondary is reported', () => {
  assert.ok(mentions(errorsFor({ secondary: ['Chest'] }), 'secondary', 'also in primary'));
});

test('fatigue must be an integer from 1 to 3', () => {
  for (const fatigue of [0, 4, 1.5, '2', null]) {
    assert.ok(mentions(errorsFor({ fatigue }), 'fatigue'), `fatigue ${fatigue}`);
  }
});

test('unilateral must be a boolean', () => {
  assert.ok(mentions(errorsFor({ unilateral: 'no' }), 'unilateral'));
});

test('cues: empty, too long, and too many sentences are reported', () => {
  assert.ok(mentions(errorsFor({ cues: '' }), 'cues'));
  assert.ok(mentions(errorsFor({ cues: 'a'.repeat(241) }), 'cues', 'longer than'));
  assert.deepEqual(errorsFor({ cues: 'a'.repeat(240) }), []);
  assert.ok(mentions(errorsFor({ cues: 'One. Two. Three. Four.' }), 'cues', 'more than 3 sentences'));
  assert.deepEqual(errorsFor({ cues: 'Use 2.5 kg plates. Control the way down.' }), []);
});

test('video_id must be null: a video is recorded once, in guidance.videos', () => {
  assert.ok(mentions(errorsFor({ video_id: 'short' }), 'video_id'));
  assert.ok(mentions(errorsFor({ video_id: 12345 }), 'video_id'));
  assert.ok(errorsFor({ video_id: 'dQw4w9WgXcQ' }).some((e) => e.includes('single-video-source')));
  assert.deepEqual(errorsFor({ video_id: null }), []);
});

test('unknown extra field and missing field are reported', () => {
  assert.ok(mentions(errorsFor({ difficulty: 3 }), 'difficulty', 'unknown field'));
  const entry = base();
  delete entry.cues;
  assert.ok(validateBank([entry], KEYS).some((e) => e.includes(': cues: missing')));
});

test('names and aliases collide case- and punctuation-insensitively', () => {
  const other = {
    ...base(),
    id: 'other-press',
    name: 'Something Else',
    aliases: ['incline dumbbell BENCH-press!'],
  };
  const errors = validateBank([base(), other], KEYS);
  assert.ok(errors.some((e) => e.startsWith('other-press: name: ') && e.includes('collides')));
  assert.ok(mentions(errorsFor({ aliases: ['Incline Dumbbell Bench Press'] }), 'aliases', 'duplicates'));
});

test('normalizeName lowercases and strips non-alphanumerics', () => {
  assert.equal(normalizeName('Push-up - tempo'), 'pushuptempo');
});

test('rule pattern-primary: primary[0] must suit the pattern', () => {
  assert.ok(mentions(errorsFor({ primary: ['Biceps'] }), 'primary', 'rule pattern-primary'));
});

test('rule equipment-pattern: single-purpose machines keep to their patterns', () => {
  const errors = errorsFor({ equipment: ['leg_curl'], pattern: 'horizontal-push' });
  assert.ok(mentions(errors, 'pattern', 'rule equipment-pattern'));
  assert.deepEqual(errorsFor({ equipment: ['leg_curl'], pattern: 'knee-flexion', primary: ['Hamstrings'], secondary: [] }), []);
});

test('rule bodyweight-pattern: [] equipment only for bodyweight patterns', () => {
  const errors = errorsFor({ pattern: 'chest-fly', equipment: [] });
  assert.ok(mentions(errors, 'equipment', 'rule bodyweight-pattern'));
});

test('rule vertical-push-needs-overhead', () => {
  const press = { pattern: 'vertical-push', primary: ['Front-Delts'], secondary: ['Triceps'], contra: [] };
  assert.ok(mentions(errorsFor(press), 'contra', 'vertical-push-needs-overhead'));
  assert.deepEqual(errorsFor({ ...press, contra: ['overhead'] }), []);
});

test('rule loaded-hinge-needs-lumbar-load', () => {
  const hinge = {
    pattern: 'hinge',
    primary: ['Hamstrings'],
    secondary: ['Glutes'],
    equipment: ['barbell'],
    contra: [],
  };
  assert.ok(mentions(errorsFor(hinge), 'contra', 'loaded-hinge-needs-lumbar-load'));
  assert.deepEqual(errorsFor({ ...hinge, contra: ['lumbar-load'] }), []);
  assert.deepEqual(errorsFor({ ...hinge, equipment: ['dumbbells'] }), []);
});

test('rule loaded-hinge-needs-lumbar-load also covers trap_bar', () => {
  const hinge = {
    pattern: 'hinge',
    primary: ['Glutes'],
    secondary: ['Hamstrings'],
    equipment: ['trap_bar'],
    contra: [],
  };
  assert.ok(mentions(errorsFor(hinge), 'contra', 'loaded-hinge-needs-lumbar-load'));
  assert.deepEqual(errorsFor({ ...hinge, contra: ['lumbar-load'] }), []);
});

test('rule barbell-squat-needs-lumbar-load covers barbell and squat_rack squats', () => {
  const squat = {
    pattern: 'squat',
    primary: ['Quads'],
    secondary: ['Glutes'],
    equipment: ['barbell'],
    contra: [],
  };
  assert.ok(mentions(errorsFor(squat), 'contra', 'barbell-squat-needs-lumbar-load'));
  assert.deepEqual(errorsFor({ ...squat, contra: ['lumbar-load'] }), []);
  assert.deepEqual(errorsFor({ ...squat, equipment: ['dumbbells'] }), []);
});

test('rule vertical-pull-needs-overhead', () => {
  const pull = {
    pattern: 'vertical-pull',
    primary: ['Lats'],
    secondary: ['Biceps'],
    equipment: ['dumbbells'],
    contra: [],
  };
  assert.ok(mentions(errorsFor(pull), 'contra', 'vertical-pull-needs-overhead'));
  assert.deepEqual(errorsFor({ ...pull, contra: ['overhead'] }), []);
});

test('rule equipment-pattern holds for every single-purpose key, not just leg_curl', () => {
  const allKeys = Object.keys(vocab.EQUIPMENT_PATTERNS);
  for (const key of allKeys) {
    const wrongPattern = vocab.PATTERNS.find((p) => !vocab.EQUIPMENT_PATTERNS[key]?.includes(p)) ?? '';
    const errors = validateBank([{ ...base(), pattern: wrongPattern, primary: [vocab.PATTERN_PRIMARY[wrongPattern]?.[0]], equipment: [key], contra: [...vocab.CONTRA] }], [...KEYS, key]);
    assert.ok(
      errors.some((e) => e.includes('rule equipment-pattern') && e.includes(key)),
      `${key} was accepted with ${wrongPattern}`,
    );
  }
});

test('a non-bodyweight pattern with equipment [] is rejected, and floor_mat is accepted', () => {
  const errors = errorsFor({ pattern: 'chest-fly', primary: ['Chest'], equipment: [] });
  assert.ok(mentions(errors, 'equipment', 'rule bodyweight-pattern'));
  assert.deepEqual(errorsFor({ pattern: 'chest-fly', primary: ['Chest'], equipment: ['floor_mat'] }), []);
});

test('duplicate ids do not hide a name collision', () => {
  const errors = validateBank([base(), base()], KEYS);
  assert.ok(errors.some((e) => e.includes(': id: duplicate id')));
  assert.ok(errors.some((e) => e.includes(': name: ') && e.includes('collides')));
});

const VALIDATE = join(import.meta.dirname, 'validate.ts');
const cli = (...args: string[]) => spawnSync(process.execPath, [VALIDATE, ...args], { encoding: 'utf8' });

test('CLI: the committed bank prints OK and exits 0', () => {
  const result = cli();
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /^OK: \d+ exercises/);
});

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

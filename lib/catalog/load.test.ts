import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadBank, loadEquipment } from './load.ts';

const DATA = join(import.meta.dirname, '..', '..', 'data');
const templateBank = JSON.parse(readFileSync(join(DATA, 'exercises.json'), 'utf8'));
const templateEquipment = JSON.parse(readFileSync(join(DATA, 'equipment.json'), 'utf8'));

/** An instance folder holding the given overlays (objects are written as JSON, strings as they are). */
const instance = (files: Record<string, unknown>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'overlay-'));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), typeof content === 'string' ? content : JSON.stringify(content));
  return dir;
};

const NEW_ITEM = { key: 'climbing_wall', label: 'Climbing Wall', category: 'Other' };
const NEW_EXERCISE = { ...templateBank[0], id: 'wall-hang', name: 'Wall Hang', aliases: [] };

test('without an overlay, both lists are the template files as they are', () => {
  const empty = instance({});
  assert.deepEqual(loadBank(empty), templateBank);
  assert.deepEqual(loadEquipment(empty), templateEquipment);
  assert.deepEqual(loadBank(null), templateBank);
  assert.deepEqual(loadEquipment(null), templateEquipment);
});

test('an overlay adds entries at the end and replaces the overridden fields of a template entry in place', () => {
  const dir = instance({
    'exercises.json': { add: [NEW_EXERCISE], override: { [templateBank[1].id]: { cues: 'Our gym cue.', name: 'Renamed' } } },
    'equipment.json': { add: [NEW_ITEM], override: { barbell: { label: 'Olympic Bar' } } },
  });
  const bank = loadBank(dir);
  assert.equal(bank.length, templateBank.length + 1);
  assert.deepEqual(bank.at(-1), NEW_EXERCISE);
  assert.deepEqual(bank[1], { ...templateBank[1], cues: 'Our gym cue.', name: 'Renamed' });
  assert.deepEqual(bank[2], templateBank[2]);
  const equipment = loadEquipment(dir);
  assert.deepEqual(equipment.at(-1), NEW_ITEM);
  assert.deepEqual(
    equipment.find((e) => e.key === 'barbell'),
    { key: 'barbell', label: 'Olympic Bar', category: 'Free Weights & Bars' },
  );
  assert.deepEqual(loadBank(null), templateBank, 'the template is untouched');
});

const first = templateBank[0].id;
const refusals: [string, 'exercises.json' | 'equipment.json', unknown, RegExp][] = [
  ['not JSON', 'equipment.json', '{ "add": [', /equipment\.json: not valid JSON/],
  ['not an object', 'exercises.json', [], /must be an object with "add" and\/or "override"/],
  ['an unknown top-level key (no removal)', 'exercises.json', { disable: [first] }, /unknown key "disable" \(allowed: add, override; a template entry cannot be removed\)/],
  ['add not an array', 'exercises.json', { add: {} }, /"add" must be an array/],
  ['an added entry without an id', 'exercises.json', { add: [{ name: 'X' }] }, /add\[0\]: must be an object with a string "id"/],
  ['an added id the template has', 'exercises.json', { add: [{ ...NEW_EXERCISE, id: first }] }, new RegExp(`add\\[0\\]: "${first}" is a template entry: change its fields under "override"`)],
  ['an id added twice', 'exercises.json', { add: [NEW_EXERCISE, NEW_EXERCISE] }, /add\[1\]: "wall-hang" is added twice/],
  ['an override of an unknown id', 'exercises.json', { override: { 'no-such-lift': { cues: 'x' } } }, /override "no-such-lift": no template entry has this id/],
  ['an override of an added id', 'exercises.json', { add: [NEW_EXERCISE], override: { 'wall-hang': { cues: 'x' } } }, /it is one of yours: edit it under "add"/],
  [
    'a field that is not overridable',
    'exercises.json',
    { override: { [first]: { pattern: 'squat' } } },
    /"pattern" cannot be overridden \(only name, aliases, cues, guidance\): add an entry with its own id instead/,
  ],
  ['an empty override', 'exercises.json', { override: { [first]: {} } }, /must be an object with at least one of name, aliases, cues, guidance/],
  ['a mistyped field', 'exercises.json', { override: { [first]: { aliases: 'Dip' } } }, /"aliases" must be an array of strings/],
  ['an empty name', 'exercises.json', { override: { [first]: { name: ' ' } } }, /"name" must be a non-empty string/],
  ['a bad equipment key', 'equipment.json', { add: [{ ...NEW_ITEM, key: 'Climbing Wall' }] }, /"key" must be lower-case letters, digits and underscores/],
  ['an item without a label', 'equipment.json', { add: [{ key: 'wall', category: 'Other' }] }, /"label" must be a non-empty string/],
  ['an item with another field', 'equipment.json', { add: [{ ...NEW_ITEM, weight: 3 }] }, /unknown field "weight"/],
  ['an equipment key override', 'equipment.json', { override: { barbell: { key: 'bar' } } }, /"key" cannot be overridden \(only label, category\)/],
];

for (const [label, name, content, message] of refusals) {
  test(`refuses an overlay with ${label}`, () => {
    const dir = instance({ [name]: content });
    assert.throws(() => (name === 'exercises.json' ? loadBank(dir) : loadEquipment(dir)), message);
  });
}

test('every problem of an overlay is reported at once, each prefixed with the file', () => {
  const dir = instance({ 'exercises.json': { add: [{}], override: { nope: { cues: 'x' } } } });
  assert.throws(
    () => loadBank(dir),
    (error: Error) => error.message.split('\n').length === 2 && error.message.split('\n').every((line) => line.includes('exercises.json: ')),
  );
});

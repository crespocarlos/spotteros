import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { normalizeName, validateBank } from './validate.ts';
import vocab from './vocab.ts';

const readJson = (...parts: string[]): unknown => JSON.parse(readFileSync(join(import.meta.dirname, ...parts), 'utf8'));

interface BankRow {
  id: string;
  name: string;
  aliases: string[];
  pattern: string;
  equipment: string[];
}

const bank = readJson('..', '..', 'data', 'exercises.json') as BankRow[];
const equipment = readJson('..', '..', 'data', 'equipment.json') as { key: string }[];
const equipmentKeys = equipment.map((e) => e.key);
const legacyNames = readJson('legacy-names.json') as string[];

const usable = (kit: string[]) => bank.filter((e) => e.equipment.every((k) => kit.includes(k)));
const countByPattern = (entries: BankRow[]): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const e of entries) counts[e.pattern] = (counts[e.pattern] ?? 0) + 1;
  return counts;
};

test('the committed bank passes the validator and has 110 to 240 entries', () => {
  assert.deepEqual(validateBank(bank, equipmentKeys), []);
  assert.ok(bank.length >= 110 && bank.length <= 240, `bank has ${bank.length} entries`);
});

test('every pattern has at least 4 entries', () => {
  const counts = countByPattern(bank);
  const short = vocab.PATTERNS.filter((p) => (counts[p] ?? 0) < 4).map((p) => `${p} (${counts[p] ?? 0})`);
  assert.deepEqual(short, [], `patterns with fewer than 4 entries: ${short.join(', ')}`);
});

test('every usable equipment key is required by at least one entry', () => {
  const used = new Set(bank.flatMap((e) => e.equipment));
  const missing = equipmentKeys.filter((k) => !vocab.NON_REQUIREMENT_EQUIPMENT.includes(k) && !used.has(k));
  assert.deepEqual(missing, [], `equipment keys no exercise uses: ${missing.join(', ')}`);
});

test('NON_REQUIREMENT_EQUIPMENT only names keys that exist in equipment.json', () => {
  const unknown = vocab.NON_REQUIREMENT_EQUIPMENT.filter((k) => !equipmentKeys.includes(k));
  assert.deepEqual(unknown, [], `not in equipment.json: ${unknown.join(', ')}`);
});

test('home kit (dumbbells, adjustable_bench, floor_mat) covers the core patterns twice', () => {
  const counts = countByPattern(usable(['dumbbells', 'adjustable_bench', 'floor_mat']));
  const patterns = ['horizontal-push', 'vertical-push', 'horizontal-pull', 'squat', 'hinge', 'single-leg', 'elbow-flexion', 'elbow-extension', 'lateral-delt', 'core-flexion'];
  const short = patterns.filter((p) => (counts[p] ?? 0) < 2).map((p) => `${p} (${counts[p] ?? 0})`);
  assert.deepEqual(short, [], `home kit has fewer than 2 entries for: ${short.join(', ')}`);
});

test('bodyweight kit (floor_mat, pullup_dip_station) covers six patterns', () => {
  const counts = countByPattern(usable(['floor_mat', 'pullup_dip_station']));
  const patterns = ['horizontal-push', 'squat', 'hinge', 'single-leg', 'core-flexion', 'core-anti-extension'];
  const short = patterns.filter((p) => (counts[p] ?? 0) < 1);
  assert.deepEqual(short, [], `bodyweight kit has no entry for: ${short.join(', ')}`);
});

test('every historical exercise name resolves to exactly one entry', () => {
  const index = new Map();
  for (const entry of bank) {
    for (const label of [entry.name, ...entry.aliases]) {
      const key = normalizeName(label);
      index.set(key, [...(index.get(key) ?? []), entry.id]);
    }
  }
  const problems = [];
  for (const name of legacyNames) {
    const ids = [...new Set(index.get(normalizeName(name)) ?? [])];
    if (ids.length !== 1) problems.push(`${name} -> ${ids.length === 0 ? 'no entry' : ids.join(', ')}`);
  }
  assert.deepEqual(problems, [], `unresolved legacy names:\n${problems.join('\n')}`);
});

test('legacy-names.json has the 57 distinct names it was extracted with', () => {
  assert.equal(legacyNames.length, 57);
  assert.equal(new Set(legacyNames).size, 57);
});

test('every EQUIPMENT_PATTERNS key exists in equipment.json and lists only real patterns', () => {
  const unknownKeys = Object.keys(vocab.EQUIPMENT_PATTERNS).filter((k) => !equipmentKeys.includes(k));
  assert.deepEqual(unknownKeys, [], `keys not in equipment.json: ${unknownKeys.join(', ')}`);
  const unknownPatterns = Object.values(vocab.EQUIPMENT_PATTERNS)
    .flat()
    .filter((p) => !vocab.PATTERNS.includes(p));
  assert.deepEqual(unknownPatterns, [], `unknown patterns: ${unknownPatterns.join(', ')}`);
});

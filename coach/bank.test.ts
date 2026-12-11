import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import vocab from '../scripts/exercises/vocab.ts';
import { loadBank, patternMuscles, patternsFor } from './bank.ts';
import { PROFILES } from './fixtures.ts';
import { slotPool } from './select/candidates.ts';

const muscles = patternMuscles(loadBank());

/** An instance folder with the two overlays: one exercise on a new piece of equipment, other cues on a template one. */
const overlays = (added: Record<string, unknown>): string => {
  const dir = mkdtempSync(join(tmpdir(), 'coach-overlay-'));
  writeFileSync(join(dir, 'equipment.json'), JSON.stringify({ add: [{ key: 'climbing_wall', label: 'Climbing Wall', category: 'Other' }] }));
  writeFileSync(join(dir, 'exercises.json'), JSON.stringify({ add: [added], override: { 'single-arm-cable-pulldown': { cues: 'Our cue: pull the elbow to the hip.' } } }));
  return dir;
};

const wallPull = {
  id: 'wall-pull-up',
  name: 'Climbing Wall Pull-up',
  aliases: [],
  pattern: 'vertical-pull',
  primary: ['Lats'],
  secondary: ['Biceps'],
  equipment: ['climbing_wall'],
  roles: ['accessory'],
  fatigue: 2,
  unilateral: false,
  variation: ['wall'],
  contra: ['overhead'],
  cues: 'Hold two big holds. Pull the chest to the wall. Lower under control.',
  video_id: null,
};

test("the deployment's overlays reach what the coach plans from: the added exercise on its new equipment, the overridden cues", () => {
  const bank = loadBank(overlays(wallPull));
  assert.equal(bank.find((e) => e.id === 'single-arm-cable-pulldown')?.cues, 'Our cue: pull the elbow to the hip.');
  const profile = { ...PROFILES.a, equipment: ['climbing_wall'] } as NonNullable<typeof PROFILES.a>;
  const pool = slotPool({ slot: { pattern: 'vertical-pull', role: 'accessory' }, profile, bank }).entries.map((e) => e.id);
  assert.deepEqual(pool, ['wall-pull-up']);
});

test('an added exercise that breaks a bank rule stops the coach with the validator message', () => {
  assert.throws(() => loadBank(overlays({ ...wallPull, pattern: 'flying' })), /does not pass npm run validate:exercises:\nwall-pull-up: pattern: unknown pattern "flying"/);
});

test('every pattern is present with a primary muscle', () => {
  for (const p of vocab.PATTERNS) {
    assert.ok(muscles[p], p);
    assert.ok(muscles[p].primary, `${p} has a primary`);
  }
});

test('known results from the real bank', () => {
  assert.equal(muscles['horizontal-push']?.primary, 'Chest');
  assert.equal(muscles.squat?.primary, 'Quads');
  assert.equal(muscles['core-flexion']?.primary, 'Abs');
  assert.equal(muscles.hinge?.primary, 'Glutes');
  assert.ok(muscles.hinge?.secondary.includes('Hamstrings'));
});

test('a pattern primary is never repeated as its own secondary', () => {
  for (const [p, m] of Object.entries(muscles)) assert.ok(!m.secondary.includes(m.primary), p);
});

test('patternsFor lists patterns in PATTERNS order', () => {
  const list = patternsFor('Chest', muscles);
  assert.ok(list.includes('horizontal-push'));
  const order = vocab.PATTERNS;
  assert.deepEqual(
    list,
    [...list].sort((a, b) => order.indexOf(a) - order.indexOf(b)),
  );
});

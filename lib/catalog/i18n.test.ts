import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadValidBank } from '../../scripts/exercises/validate.ts';
import { staleTranslations } from '../../scripts/i18n-sources.ts';
import { LANGUAGES } from '../i18n/language.ts';
import { GUIDANCE_TEXT_FIELDS, loadBank, loadEquipment, translateList, translationPath, translationSource } from './load.ts';

// The template's catalogue in each language (data/i18n/<language>/) and how a deployment reads it: template, then the
// translation, then the deployment's own overlay (docs/i18n.md, "The catalogue").

const ROOT = join(import.meta.dirname, '..', '..');
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const templateBank = read(join(ROOT, 'data', 'exercises.json')) as { id: string; name: string; aliases: string[]; guidance?: Record<string, unknown> }[];
const templateEquipment = read(join(ROOT, 'data', 'equipment.json')) as { key: string; label: string; category: string }[];
const example = read(join(ROOT, 'instance', 'spotter.config.example.json')) as Record<string, unknown>;
const TRANSLATED = LANGUAGES.filter((language) => language !== 'en');

/** An instance folder whose config is the example's in `language`, with the given overlays. */
const instance = (language: string, files: Record<string, unknown> = {}): string => {
  const dir = mkdtempSync(join(tmpdir(), 'i18n-'));
  writeFileSync(join(dir, 'spotter.config.json'), JSON.stringify({ ...example, language }));
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), JSON.stringify(content));
  return dir;
};

for (const language of TRANSLATED) {
  test(`${language}: every template exercise and equipment item has a translation, and nothing else does`, () => {
    const bank = read(translationPath('exercises.json', language) as string) as Record<string, { guidance?: Record<string, unknown> }>;
    const equipment = read(translationPath('equipment.json', language) as string) as Record<string, unknown>;
    assert.deepEqual(Object.keys(bank).sort(), templateBank.map((e) => e.id).sort(), 'the exercise ids');
    assert.deepEqual(Object.keys(equipment).sort(), templateEquipment.map((e) => e.key).sort(), 'the equipment keys');
    // Every guidance the template has is translated whole: a missing field would show English inside a translated sheet.
    const partial = templateBank.filter((e) => e.guidance !== undefined && GUIDANCE_TEXT_FIELDS.some((f) => bank[e.id]?.guidance?.[f] === undefined)).map((e) => e.id);
    assert.deepEqual(partial, [], 'entries whose guidance is not translated in full');
  });

  test(`${language}: the translated bank passes the validator, and every English name is still an alias`, () => {
    const dir = instance(language);
    const bank = loadValidBank(dir);
    for (const [i, entry] of templateBank.entries()) {
      const own = bank[i];
      assert.equal(own?.id, entry.id);
      // A history imported from an English app (Strong, Hevy) still finds the exercise by its English name.
      for (const name of [entry.name, ...entry.aliases]) assert.ok(own?.name === name || own?.aliases.includes(name), `${entry.id}: "${name}" is neither its name nor an alias`);
    }
  });

  test(`${language}: "Cardio" keeps its name, which the commercial-gym preset leaves out (frontend/src/constants/equipment.ts)`, () => {
    const cardio = templateEquipment.filter((e) => e.category === 'Cardio').map((e) => e.key);
    const translated = loadEquipment(instance(language));
    assert.deepEqual(
      translated.filter((e) => e.category === 'Cardio').map((e) => e.key),
      cardio,
    );
  });
}

test('every translation still translates the template English it was made from (its `source` hash)', () => {
  for (const { language, name, ids } of staleTranslations())
    assert.deepEqual(
      ids,
      [],
      `${language}/${name}: the English of these entries changed since they were translated: ${ids.join(', ')}. Translate them again, then run node scripts/i18n-sources.ts --write <id>...`,
    );
  // The hash follows each translated English field, and nothing else.
  const guided = templateBank.find((e) => e.guidance !== undefined);
  assert.ok(guided);
  const hash = translationSource('exercises.json', guided);
  assert.notEqual(translationSource('exercises.json', { ...guided, name: `${guided.name} 2` }), hash);
  assert.notEqual(translationSource('exercises.json', { ...guided, guidance: { ...guided.guidance, summary: 'Changed.' } }), hash);
  assert.notEqual(translationSource('exercises.json', { ...guided, aliases: [...guided.aliases, 'another name'] }), hash, 'the aliases a translation keeps');
  assert.equal(translationSource('exercises.json', { ...guided, pattern: 'squat', contra: [], video_id: null }), hash, 'not a text a translation sets');
});

test('the translation applies between the template and the deployment overlay, which wins', () => {
  const [first] = templateBank;
  assert.ok(first);
  const dir = instance('pt-BR', { 'exercises.json': { override: { [first.id]: { cues: 'Our own cue.' } } }, 'equipment.json': { override: { barbell: { label: 'Our bar' } } } });
  const bank = loadBank(dir);
  const translated = (read(translationPath('exercises.json', 'pt-BR') as string) as Record<string, { name: string }>)[first.id];
  assert.equal(bank[0]?.name, translated?.name, 'the name is the translation');
  assert.equal(bank[0]?.cues, 'Our own cue.', 'the overlay wins');
  assert.equal(loadEquipment(dir).find((e) => e.key === 'barbell')?.label, 'Our bar');
  assert.deepEqual(loadBank(null), templateBank, 'null is the template in English');
  assert.deepEqual(loadBank(instance('en')), templateBank, 'an English deployment reads no translation');
});

test('a translation refuses an unknown id, a field that is not words and a guidance field it may not set', () => {
  const [first] = templateBank;
  assert.ok(first);
  const refused = (translation: unknown, pattern: RegExp) => assert.throws(() => translateList('exercises.json', templateBank, translation), pattern);
  refused({ 'no-such-exercise': { name: 'X' } }, /"no-such-exercise": no template entry has this id/);
  refused({ [first.id]: { pattern: 'squat' } }, /"pattern" is not translated/);
  refused({ [first.id]: { name: '' } }, /"name" must be a non-empty string/);
  const guided = templateBank.find((e) => e.guidance !== undefined);
  const plain = templateBank.find((e) => e.guidance === undefined);
  assert.ok(guided && plain);
  refused({ [guided.id]: { guidance: { alternatives: ['x'] } } }, /"guidance.alternatives" is not translated/);
  refused({ [plain.id]: { guidance: { summary: 'Resumo.' } } }, /the template entry has none/);
  assert.throws(() => translateList('equipment.json', templateEquipment, { barbell: { key: 'bar' } }), /"key" is not translated/);
  // A guidance merges field by field: the template's ids, videos and search terms stay.
  const [merged] = translateList('exercises.json', [guided], { [guided.id]: { guidance: { summary: 'Resumo.' } } }) as { guidance: Record<string, unknown> }[];
  assert.deepEqual(merged?.guidance, { ...guided.guidance, summary: 'Resumo.' });
});

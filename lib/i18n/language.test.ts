import assert from 'node:assert/strict';
import { mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { LANGUAGES, parseLanguage, readLanguage } from './language.ts';

test('parseLanguage: absent is English, a listed code is kept, anything else is refused', () => {
  assert.equal(parseLanguage(undefined), 'en');
  for (const language of LANGUAGES) assert.equal(parseLanguage(language), language);
  for (const bad of ['pt', 'PT-BR', '', null, 3]) assert.throws(() => parseLanguage(bad), /language must be one of en, pt-BR/);
});

test('readLanguage reads the language key alone: a config the build would refuse elsewhere still gives its language, and a changed file is read again', () => {
  const dir = mkdtempSync(join(tmpdir(), 'language-'));
  assert.equal(readLanguage(dir), 'en', 'no config: English');
  const file = join(dir, 'spotter.config.json');
  // A theme with no contrast at all: `loadInstance` refuses it; the coach and the catalogue do not read it.
  writeFileSync(file, JSON.stringify({ language: 'pt-BR', theme: { colors: { accent: '#ffffff', bg: '#ffffff' } } }));
  assert.equal(readLanguage(dir), 'pt-BR');
  writeFileSync(file, JSON.stringify({ language: 'en' }));
  utimesSync(file, new Date(), new Date(Date.now() + 5000));
  assert.equal(readLanguage(dir), 'en');
  writeFileSync(file, '{ not json');
  utimesSync(file, new Date(), new Date(Date.now() + 10000));
  assert.throws(() => readLanguage(dir), /instance config: cannot read/);
});

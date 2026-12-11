import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { LANGUAGES } from '../../frontend/brand-config.ts';
import { loadBank } from '../bank.ts';
import { must, PROFILES, runPipeline } from '../fixtures.ts';
import { languageSection, systemPromptFor } from '../model/generate.ts';
import { adaptReasons, blockReasons } from '../plan/adapt.ts';
import { loadEquipmentLabels, planToSchedule } from '../run/schedule.ts';
import { coachWords, dayTitle } from './index.ts';

// The coach writes a block in the deployment's language: the prompt asks the model for it, and the words the code
// writes itself (day titles, reasons) come from coach/i18n/. English stays as it was, byte for byte.

const SYSTEM = readFileSync(new URL('../model/prompts/system.md', import.meta.url), 'utf8').trim();
const run = runPipeline({ profile: must(PROFILES.a, 'fixture profile a'), blockNumber: 23 });
const bank = loadBank();
const labels = loadEquipmentLabels();
const schedule = (language: (typeof LANGUAGES)[number]) =>
  planToSchedule({
    skeleton: run.skeleton,
    plan: run.result.plan,
    bank,
    equipmentLabels: labels,
    fromDate: '2026-12-01',
    adjustments: { dropCandidates: [], forceRotate: [], earlyDeload: true },
    language,
  });

test('an English deployment sends the prompt file as it is; another language appends one section', () => {
  assert.equal(languageSection('en'), '');
  assert.equal(systemPromptFor(4, SYSTEM, 'en'), SYSTEM);
  assert.equal(systemPromptFor(4, SYSTEM), SYSTEM, 'English is the default');
  for (const language of LANGUAGES.filter((l) => l !== 'en')) {
    const prompt = systemPromptFor(6, SYSTEM, language);
    assert.ok(prompt.startsWith(systemPromptFor(6, SYSTEM)), 'the English prompt comes first, unchanged but for the length');
    assert.ok(prompt.endsWith(`\n\n${languageSection(language)}`));
  }
});

test('the pt-BR language section matches its snapshot', () => {
  // To accept a deliberate change: UPDATE_SNAPSHOTS=1 npm run test:coach (then bump PROMPT_VERSION).
  const file = new URL('../fixtures/prompt/language-pt-BR.txt', import.meta.url);
  const actual = `${languageSection('pt-BR')}\n`;
  if (process.env.UPDATE_SNAPSHOTS === '1' || !existsSync(file)) writeFileSync(file, actual);
  assert.equal(actual, readFileSync(file, 'utf8'), 'the language section changed: read the diff, then UPDATE_SNAPSHOTS=1 to accept it');
  assert.match(actual, /Brazilian Portuguese/);
  assert.match(actual, /exercise ids/);
});

test('a schedule is stamped with its language; pt-BR translates the day titles and the reasons, never the block title', () => {
  const en = schedule('en');
  const pt = schedule('pt-BR');
  assert.equal(en.language, 'en');
  assert.equal(pt.language, 'pt-BR');
  assert.equal(pt.title, 'Workout 23', 'the block title keys device storage (titleNumber): it stays as it is');
  assert.deepEqual(
    en.days.map((d) => d.title),
    run.skeleton.days.map((d) => d.title),
    'English titles are the skeleton titles',
  );
  pt.days.forEach((d, i) => {
    assert.equal(d.title, dayTitle(must(run.skeleton.days[i], 'day').title, coachWords('pt-BR')));
    assert.notEqual(d.title, en.days[i]?.title);
  });
  assert.deepEqual(
    pt.adaptations?.map((a) => a.code),
    en.adaptations?.map((a) => a.code),
    'the same reasons, by code',
  );
  for (const [i, a] of (pt.adaptations ?? []).entries()) assert.notEqual(a.text, en.adaptations?.[i]?.text, `${a.code} is translated`);
});

test('day titles keep their letter, and an unknown title passes through', () => {
  const pt = coachWords('pt-BR');
  assert.equal(dayTitle('Upper A', pt), 'Superiores A');
  assert.equal(dayTitle('Full Body C', pt), 'Corpo Inteiro C');
  assert.equal(dayTitle('Legs', pt), 'Pernas');
  assert.equal(dayTitle('Bonus', pt), 'Bônus');
  assert.equal(dayTitle('Something Else', pt), 'Something Else');
  assert.equal(dayTitle('Upper A', coachWords('en')), 'Upper A');
});

test('the English reasons are the words of coach/i18n/en.ts, as before', () => {
  const skeleton = { ...run.skeleton, applied: { ...run.skeleton.applied, setsScale: 0.7 } };
  const texts = blockReasons(skeleton).map((r) => r.text);
  assert.ok(texts.includes('You have been away, so week 1 is lighter: the sets listed are about 7 in 10 of a full week, so add a set where it feels easy from week 2.'));
  const ratings = adaptReasons({ dropCandidates: [], forceRotate: [], ratings: { replaced: [must(bank[0], 'bank').id], added: [] } }, bank, run.skeleton.applied, [4]);
  assert.deepEqual(
    ratings.map((r) => r.text),
    [`Used your ratings: swapped out ${bank[0]?.name}.`],
  );
});

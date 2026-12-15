import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { LANGUAGES } from '../../lib/i18n/language.ts';
import { BONUS_TITLES, isBonusTitle } from '../../lib/schedule/bonus.ts';
import { loadBank } from '../bank.ts';
import { MAX_BRIEF_CHARS, MAX_NOTE_CHARS } from '../config.ts';
import { modelAnswer, must, PROFILES, runPipeline } from '../fixtures.ts';
import { readBlock } from '../history/facts.ts';
import { languageSection, systemPromptFor } from '../model/generate.ts';
import { checkToolInput, sanitizeText } from '../model/schema.ts';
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
  assert.equal(systemPromptFor(4, SYSTEM, 'en'), SYSTEM, 'English adds nothing: the prompt file byte for byte');
  for (const language of LANGUAGES.filter((l) => l !== 'en')) {
    const prompt = systemPromptFor(6, SYSTEM, language);
    assert.ok(prompt.startsWith(systemPromptFor(6, SYSTEM, 'en')), 'the English prompt comes first, unchanged but for the length');
    assert.ok(prompt.endsWith(`\n\n${languageSection(language)}`));
  }
});

test('the pt-BR language section matches its snapshot', () => {
  // To accept a deliberate change: UPDATE_SNAPSHOTS=1 npm run test:coach (then bump PROMPT_VERSION).
  const file = new URL('../fixtures/prompt/language-pt-BR.txt', import.meta.url);
  const actual = `${languageSection('pt-BR')}\n`;
  if (process.env.UPDATE_SNAPSHOTS === '1') writeFileSync(file, actual);
  assert.ok(existsSync(file), `the snapshot ${file.pathname} is missing: run UPDATE_SNAPSHOTS=1 npm run test:coach to write it`);
  assert.equal(actual, readFileSync(file, 'utf8'), 'the language section changed: read the diff, then UPDATE_SNAPSHOTS=1 to accept it, then bump PROMPT_VERSION (coach/config.ts)');
  assert.match(actual, /Brazilian Portuguese/);
  assert.match(actual, /exercise ids/);
});

test('a schedule is stamped with its language unless English; pt-BR translates the day titles and the reasons, never the block title', () => {
  const en = schedule('en');
  const pt = schedule('pt-BR');
  assert.equal('language' in en, false, 'English stores what it always did: absent means English');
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

test('pt-BR text fits the brief and note limits: the Portuguese the coach writes itself, and a model brief and note at their limits survive the checks intact', () => {
  const pt = coachWords('pt-BR');
  // The coach's own longest sentences, with the three longest Portuguese exercise names.
  const names = Object.values(JSON.parse(readFileSync(new URL('../../data/i18n/pt-BR/exercises.json', import.meta.url), 'utf8')) as Record<string, { name: string }>)
    .map((e) => e.name)
    .sort((a, b) => b.length - a.length)
    .slice(0, 3)
    .join(', ');
  const nouns = Object.values(pt.gaps).map((g) => g.noun);
  const sentences = [
    pt.dropBonusDay,
    pt.earlyDeload(3, 4),
    pt.shorterSessions,
    pt.extraSets(12),
    pt.excluded(names),
    pt.skipped(names),
    pt.rotated(names),
    // At most three names in all (MAX_RATING_NAMES, coach/plan/adapt.ts).
    pt.ratingsUsed([pt.swappedOut(names, 9), pt.broughtIn('', 9)]),
    pt.returningLighter(7),
    pt.equipmentGap(nouns.slice(0, 3), pt.defaultSuggestion),
    pt.shorterSessionsLimit,
    pt.deloadWeek([7, 8], true),
  ];
  for (const s of sentences) assert.ok(s.length <= MAX_BRIEF_CHARS, `${s.length} > ${MAX_BRIEF_CHARS}: ${s}`);

  // A model's Portuguese at the limits: accents, "com", "você" and a line break are kept, nothing is cut.
  const brief = 'Comece com o agachamento e mantenha a técnica: você vai sentir as pernas no fim da série. Descanse o suficiente entre as séries, com calma. '
    .repeat(3)
    .slice(0, MAX_BRIEF_CHARS)
    .trimEnd();
  const note = 'Este bloco aumenta a variação dos exercícios acessórios.\nAs séries e repetições seguem o plano, com uma semana mais leve no fim. '.repeat(6).slice(0, MAX_NOTE_CHARS).trimEnd();
  assert.equal(sanitizeText(brief, MAX_BRIEF_CHARS), brief);
  assert.equal(sanitizeText(note, MAX_NOTE_CHARS), note);
  const answer = modelAnswer({ skeleton: run.skeleton, candidates: run.candidates, profile: must(PROFILES.a, 'fixture profile a') });
  const input = { ...answer, days: answer.days.map((d) => ({ ...d, coach_brief: brief })), coach_note: note };
  assert.deepEqual(checkToolInput(input, run.candidates), []);
});

test('lib/schedule/bonus.ts names a bonus title for every language and no other', () => {
  assert.deepEqual(Object.keys(BONUS_TITLES).sort(), [...LANGUAGES].sort());
});

for (const language of LANGUAGES) {
  // The app's `isBonusDay` is `isBonusTitle` of the day's title; frontend/src/stats/recommendedDay.test.ts checks it on every BONUS_TITLES entry.
  test(`${language}: the bonus day's title is a bonus day for the app (isBonusTitle, as isBonusDay reads it) and for the coach's facts`, () => {
    const title = dayTitle('Bonus', coachWords(language));
    assert.equal(BONUS_TITLES[language], title, 'lib/schedule/bonus.ts names the same title');
    assert.ok(isBonusTitle(title), `isBonusTitle("${title}")`);
    assert.ok(!isBonusTitle(dayTitle('Upper A', coachWords(language))));
    const days = ['Upper A', 'Lower A', 'Bonus'].map((t) => ({ title: dayTitle(t, coachWords(language)), exercises: [] }));
    const stored = readBlock(JSON.stringify({ from_date: '2026-12-01', to_date: '2026-12-28', days }));
    assert.equal(stored?.coreDays, 2, 'facts counts the two core days, not the bonus day');
  });
}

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

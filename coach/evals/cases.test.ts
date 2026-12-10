import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { INJURY_TAGS } from '../../lib/profile/row.ts';
import { lastBlockSlots } from '../history/ledger.ts';
import { loadCases } from './cases.ts';
import { generateCase } from './generate.ts';

const cases = loadCases();
const BODYWEIGHT_ONLY = ['floor_mat', 'no_equipment', 'pullup_dip_station'];

test('there are at least 20 profiles, each named like its file, in name order', () => {
  assert.ok(cases.length >= 20, `${cases.length} profiles`);
  assert.deepEqual(
    cases.map((c) => c.name),
    cases.map((c) => c.name).sort(),
  );
  assert.equal(new Set(cases.map((c) => c.name)).size, cases.length);
});

test('the set covers every experience level, every goal the app has, and two to six days a week', () => {
  assert.deepEqual(new Set(cases.map((c) => c.profile.experience)), new Set(['beginner', 'intermediate', 'advanced']));
  for (const goal of ['strength', 'hypertrophy', 'powerbuilding', 'fat_loss', 'maintenance', 'general_fitness'])
    assert.ok(
      cases.some((c) => c.profile.goal === goal),
      goal,
    );
  for (const days of [2, 3, 4, 5, 6])
    assert.ok(
      cases.some((c) => c.profile.days_min === days),
      `${days} days`,
    );
  assert.ok(
    cases.some((c) => c.profile.days_max > c.profile.days_min),
    'a flexible range',
  );
});

test('the set covers every injury tag, short and long sessions, minimal and full equipment', () => {
  for (const tag of INJURY_TAGS)
    assert.ok(
      cases.some((c) => c.profile.injuries.includes(tag)),
      `injury ${tag}`,
    );
  assert.ok(cases.some((c) => c.profile.session_minutes <= 30));
  assert.ok(cases.some((c) => c.profile.session_minutes >= 90));
  assert.ok(
    cases.some((c) => c.profile.equipment.every((k) => BODYWEIGHT_ONLY.includes(k))),
    'bodyweight only',
  );
  assert.ok(
    cases.some((c) => c.profile.equipment.includes('dumbbells') && !c.profile.equipment.includes('barbell')),
    'home dumbbells',
  );
  assert.ok(
    cases.some((c) => c.profile.equipment.length > 40),
    'a full gym',
  );
});

test('the set has a returning-from-break profile, one with a long avoid list and one with a ledger and adaptations', () => {
  assert.ok(cases.some((c) => c.name.startsWith('returning') && c.priorBlocks > 0 && (c.facts?.adherence ?? 1) < 0.3));
  assert.ok(cases.some((c) => c.profile.avoid_equipment.length >= 5));
  assert.ok(cases.some((c) => c.priorBlocks >= 3 && c.facts?.recentEfforts?.length));
});

test('the set has a person returning after four weeks away, a brand-new person with no history, and a 30-minute strength lifter', () => {
  assert.ok(cases.some((c) => c.name.startsWith('returning') && (c.facts?.daysSinceLastSession ?? 0) >= 28 && c.priorBlocks > 0));
  assert.ok(cases.some((c) => c.priorBlocks === 0 && c.blockNumber === 1 && !c.facts && c.name.startsWith('new-person')));
  assert.ok(cases.some((c) => c.profile.goal === 'strength' && c.profile.session_minutes <= 30));
  assert.ok(cases.some((c) => c.profile.experience === 'beginner' && c.profile.goal === 'strength'));
});

test('the three phases all appear, and a prior block count never exceeds the block number', () => {
  assert.deepEqual(new Set(cases.map((c) => c.phase)), new Set(['volume', 'intensity', 'variation']));
  for (const c of cases) assert.ok(c.priorBlocks < c.blockNumber, c.name);
});

test('a bad profile file is refused with its name and the reason', () => {
  const dir = mkdtempSync(join(tmpdir(), 'evals-'));
  const base = {
    name: 'bad',
    description: 'x',
    profile: { experience: 'beginner', goal: 'strength', days_min: 3, days_max: 3, session_minutes: 60, equipment: ['dumbbells'], avoid_equipment: [], injuries: [] },
  };
  const url = pathToFileURL(`${dir}/`);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, profile: { ...base.profile, goal: 'bulk' } }));
  assert.throws(() => loadCases(url), /bad\.json: unknown goal bulk/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, profile: { ...base.profile, equipment: ['trampoline'] } }));
  assert.throws(() => loadCases(url), /unknown equipment key trampoline/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, name: 'other' }));
  assert.throws(() => loadCases(url), /"name" must equal the file name/);
  const { injuries: _unused, ...noInjuries } = base.profile;
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, profile: noInjuries }));
  assert.throws(() => loadCases(url), /profile\.injuries is missing/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, excluded: ['no-such-exercise'] }));
  assert.throws(() => loadCases(url), /excluded id no-such-exercise is not in the exercise bank/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, excluded: 'goblet-squat' }));
  assert.throws(() => loadCases(url), /"excluded" must be a list of exercise ids/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, ratings: { 'no-such-exercise': 1 } }));
  assert.throws(() => loadCases(url), /rated id no-such-exercise is not in the exercise bank/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, ratings: { 'goblet-squat': 2 } }));
  assert.throws(() => loadCases(url), /the rating of goblet-squat must be 1, 0 or -1/);
  writeFileSync(join(dir, 'bad.json'), JSON.stringify({ ...base, ratings: ['goblet-squat'] }));
  assert.throws(() => loadCases(url), /"ratings" must be an object/);
});

test('two profiles have ratings, one of them a disliked main lift its prior block would anchor, which the block releases and words', () => {
  const rated = cases.filter((c) => Object.keys(c.ratings ?? {}).length > 0);
  assert.ok(rated.length >= 2);
  const anchored = rated.map((c) => generateCase(c)).find((g) => g.releasedAnchors.length > 0);
  assert.ok(anchored, 'a profile releases a disliked anchor');
  assert.ok(anchored.schedule.adaptations?.some((a) => a.code === 'ratings_used'));
  const last = lastBlockSlots(anchored.history);
  for (const id of anchored.releasedAnchors) assert.ok(!anchored.plan.slots.some((p) => p.exerciseId === id && last[`${p.day}:${p.slot}`] === id), `${id} left its slot`);
});

test('two profiles have exclusions, one of them the main lift its prior block would anchor', () => {
  const withExclusions = cases.filter((c) => (c.excluded?.length ?? 0) > 0);
  assert.ok(withExclusions.length >= 2);
  assert.ok(withExclusions.some((c) => c.priorBlocks > 0 && c.phase === 'intensity'));
});

test('"@all" in equipment expands to every key the app knows', () => {
  const full = cases.find((c) => c.profile.equipment.length > 40);
  assert.ok(full);
  assert.ok(!full.profile.equipment.includes('@all'));
  assert.ok(full.profile.equipment.includes('barbell') && full.profile.equipment.includes('dumbbells'));
});

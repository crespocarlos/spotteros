import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { catalogLanguage, INSTANCE_ROOT, overlayExists } from '../../lib/catalog/load.ts';
import { PROMPT_VERSION } from '../config.ts';
import { loadCases } from '../evals/cases.ts';
import { generateCase } from '../evals/generate.ts';
import type { Rating } from '../history/choices.ts';
import { buildUserMessage } from './prompt.ts';
import { buildToolSchema } from './schema.ts';

// The whole request the model gets for two profiles, written to coach/fixtures/prompt/. A change to the
// system prompt, the user message, the tool schema or the planner shows up here as a diff to read.
// To accept a deliberate change: UPDATE_SNAPSHOTS=1 npm run test:coach (then bump PROMPT_VERSION).

const SYSTEM = readFileSync(new URL('./prompts/system.md', import.meta.url), 'utf8').trim();

const LAST_TIME = { 'flat-barbell-bench-press': '3 sets, top 80 kg x 8 (RPE 8)', 'barbell-back-squat': '3 sets, top 100 kg x 6 (RPE 9)' };

// Ratings for the first profile, so its slots show both a `liked` and a `disliked` list.
const RATINGS: Record<string, Map<string, Rating>> = {
  'intermediate-hypertrophy-4d-gym-intensity': new Map([
    ['landmine-row', 1],
    ['arnold-press', -1],
    ['ez-bar-skull-crusher', 0],
  ]),
};

function request(name: string): string {
  const c = loadCases().find((x) => x.name === name);
  assert.ok(c, `no eval profile ${name}`);
  const g = generateCase(c);
  const user = buildUserMessage({
    skeleton: g.skeleton,
    candidates: g.candidates,
    profile: c.profile,
    facts: { lines: ['Completed 10 of 12 planned sessions in this block (4 weeks).', 'Sessions averaged 52 minutes, against a limit of 60.'] },
    notes: {
      favourites_note: 'I like cable rows.',
      sessionNotes: ['Left knee felt tight on lunges.'],
      exerciseFeedback: [{ exerciseId: 'dumbbell-walking-lunge', name: 'Walking lunge', rating: -1, reasons: ['hurts'], note: 'Knee again.' }],
    },
    lastTime: LAST_TIME,
    preferences: RATINGS[name] ?? new Map(),
  });
  const pretty = JSON.stringify(JSON.parse(user), null, 1);
  return [`# prompt version ${PROMPT_VERSION}`, '', '## system', '', SYSTEM, '', '## tool', '', JSON.stringify(buildToolSchema(g.candidates), null, 1), '', '## user', '', pretty, ''].join('\n');
}

// The snapshot is the template bank's request in English: a deployment's overlay (a renamed or added exercise) or its
// language (a translated bank) changes it, and accepting that would edit a template file. There the test is skipped,
// with the reason printed.
const overlaid = overlayExists('exercises.json') || overlayExists('equipment.json') || catalogLanguage(INSTANCE_ROOT) !== 'en';
const skip = overlaid ? 'instance/exercises.json, instance/equipment.json or a language other than English changes the bank this snapshot was taken from' : false;

for (const name of ['intermediate-hypertrophy-4d-gym-intensity']) {
  test(`the assembled request for ${name} matches its snapshot`, { skip }, () => {
    const file = new URL(`../fixtures/prompt/${name}.txt`, import.meta.url);
    const actual = request(name);
    if (process.env.UPDATE_SNAPSHOTS === '1') writeFileSync(file, actual);
    assert.ok(existsSync(file), `the snapshot ${file.pathname} is missing: run UPDATE_SNAPSHOTS=1 npm run test:coach to write it`);
    assert.equal(actual, readFileSync(file, 'utf8'), 'the prompt changed: read the diff, then UPDATE_SNAPSHOTS=1 to accept it, then bump PROMPT_VERSION (coach/config.ts)');
  });
}

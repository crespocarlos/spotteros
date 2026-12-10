import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_BRIEF_CHARS, MAX_FLAG_CHARS, MAX_NOTE_CHARS } from '../config.ts';
import type { Candidate, CandidateMap } from '../types.ts';
import { buildToolSchema, checkToolInput, choiceKeys, dayIndexes, sanitizeText } from './schema.ts';

const cand = (id: string, anchor = false): Candidate => ({ id, name: id, novel: true, anchor });
const candidates: CandidateMap = {
  '0:0': [cand('squat-a', true)],
  '0:1': [cand('press-a'), cand('press-b'), cand('press-c')],
  '0:2': [cand('only-one')],
  '1:0': [cand('row-a'), cand('row-b')],
};

type Schema = {
  properties: {
    choices: { required: string[]; properties: Record<string, { enum: string[] }> };
    days: { items: { properties: Record<string, Record<string, unknown>> } };
    coach_note: { maxLength: number };
    flags: { items: { properties: Record<string, Record<string, unknown>> } };
  };
};
const schema = () => buildToolSchema(candidates).input_schema as unknown as Schema;

const good = () => ({
  days: [
    { index: 0, coach_brief: 'Heavy first.' },
    { index: 1, coach_brief: 'Pull day.' },
  ],
  choices: { '0:1': 'press-b', '1:0': 'row-a' },
  coach_note: 'A note.',
  flags: [{ code: 'data_gap', message: 'No effort data.' }],
});
const rules = (input: unknown) => checkToolInput(input, candidates).map((v) => v.detail);

test('only slots with more than one candidate are asked, each with an enum of exactly its ids', () => {
  assert.deepEqual(choiceKeys(candidates), ['0:1', '1:0']);
  const { choices } = schema().properties;
  assert.deepEqual(choices.required, ['0:1', '1:0']);
  assert.deepEqual(Object.keys(choices.properties), ['0:1', '1:0']);
  assert.deepEqual(choices.properties['0:1']?.enum, ['press-a', 'press-b', 'press-c']);
  assert.deepEqual(choices.properties['1:0']?.enum, ['row-a', 'row-b']);
});

test('the schema carries the limits and the flag codes', () => {
  const s = schema().properties;
  assert.equal(s.days.items.properties.coach_brief?.maxLength, MAX_BRIEF_CHARS);
  assert.equal(s.coach_note.maxLength, MAX_NOTE_CHARS);
  assert.equal(s.flags.items.properties.message?.maxLength, MAX_FLAG_CHARS);
  assert.deepEqual(s.flags.items.properties.code?.enum, ['notes_ignored', 'request_unsatisfiable', 'plan_concern', 'data_gap']);
  assert.deepEqual(dayIndexes(candidates), [0, 1]);
  assert.equal(buildToolSchema(candidates).name, 'submit_block');
});

test('a correct answer has no violations', () => {
  assert.deepEqual(checkToolInput(good(), candidates), []);
});

test('an unknown candidate id, a missing slot, an extra slot', () => {
  assert.match(rules({ ...good(), choices: { '0:1': 'made-up', '1:0': 'row-a' } }).join(), /"made-up" is not a candidate for slot 0:1/);
  assert.match(rules({ ...good(), choices: { '1:0': 'row-a' } }).join(), /slot 0:1 has no choice/);
  assert.match(rules({ ...good(), choices: { '0:1': 'press-a', '1:0': 'row-a', '0:0': 'squat-a' } }).join(), /"0:0", which is not a slot to choose for/);
});

test('over-long brief, note and flag message', () => {
  assert.match(
    rules({
      ...good(),
      days: [
        { index: 0, coach_brief: 'x'.repeat(281) },
        { index: 1, coach_brief: 'ok' },
      ],
    }).join(),
    /281 characters/,
  );
  assert.match(rules({ ...good(), coach_note: 'x'.repeat(601) }).join(), /601 characters/);
  assert.match(rules({ ...good(), flags: [{ code: 'data_gap', message: 'x'.repeat(201) }] }).join(), /201 characters/);
});

test('extra keys at every level', () => {
  assert.match(rules({ ...good(), extra: 1 }).join(), /unexpected key "extra"/);
  assert.match(
    rules({
      ...good(),
      days: [
        { index: 0, coach_brief: 'a', note: 'b' },
        { index: 1, coach_brief: 'c' },
      ],
    }).join(),
    /unexpected key "note" in a days entry/,
  );
  assert.match(rules({ ...good(), flags: [{ code: 'data_gap', message: 'm', severity: 'high' }] }).join(), /unexpected key "severity" in a flag/);
});

test('duplicate, out-of-range and missing day indices', () => {
  assert.match(
    rules({
      ...good(),
      days: [
        { index: 0, coach_brief: 'a' },
        { index: 0, coach_brief: 'b' },
      ],
    }).join(),
    /day index 0 appears more than once/,
  );
  assert.match(
    rules({
      ...good(),
      days: [
        { index: 0, coach_brief: 'a' },
        { index: 7, coach_brief: 'b' },
      ],
    }).join(),
    /day index 7 is not one of 0, 1/,
  );
  assert.match(rules({ ...good(), days: [{ index: 0, coach_brief: 'a' }] }).join(), /day 1 has no brief/);
  assert.match(
    rules({
      ...good(),
      days: [
        { index: 0.5, coach_brief: 'a' },
        { index: 1, coach_brief: 'b' },
      ],
    }).join(),
    /day index 0.5/,
  );
});

test('wrong types', () => {
  assert.match(rules('text').join(), /not an object/);
  assert.match(rules(null).join(), /not an object/);
  assert.match(rules({ ...good(), days: 'none' }).join(), /days must be an array/);
  assert.match(rules({ ...good(), choices: [] }).join(), /choices must be an object/);
  assert.match(rules({ ...good(), choices: { '0:1': 7, '1:0': 'row-a' } }).join(), /must be a string/);
  assert.match(rules({ ...good(), coach_note: 3 }).join(), /coach_note must be a string/);
  assert.match(rules({ ...good(), flags: {} }).join(), /flags must be an array/);
  assert.match(
    rules({
      ...good(),
      days: [
        { index: 0, coach_brief: 5 },
        { index: 1, coach_brief: 'ok' },
      ],
    }).join(),
    /brief for day 0 must be a string/,
  );
});

test('a flag code outside the enum, and too many flags', () => {
  assert.match(rules({ ...good(), flags: [{ code: 'urgent', message: 'm' }] }).join(), /flag code urgent is not one of/);
  const many = Array.from({ length: 7 }, () => ({ code: 'data_gap', message: 'm' }));
  assert.match(rules({ ...good(), flags: many }).join(), /at most 6 flags/);
});

test('a brief or note that is empty once markup and links are removed is rejected', () => {
  const v = (input: unknown) =>
    checkToolInput(input, candidates)
      .map((x) => x.detail)
      .join(' | ');
  assert.match(
    v({
      ...good(),
      days: [
        { index: 0, coach_brief: '<b></b>' },
        { index: 1, coach_brief: 'ok' },
      ],
    }),
    /brief for day 0 is empty once markup and links are removed/,
  );
  assert.match(
    v({
      ...good(),
      days: [
        { index: 0, coach_brief: 'ok' },
        { index: 1, coach_brief: 'https://x.y' },
      ],
    }),
    /brief for day 1 is empty/,
  );
  assert.match(v({ ...good(), coach_note: '   ' }), /coach_note is empty/);
});

test('choices has no required list when nothing is asked', () => {
  const only: CandidateMap = { '0:0': [cand('a', true)], '0:1': [cand('b')] };
  const { choices } = (buildToolSchema(only).input_schema as unknown as { properties: { choices: Record<string, unknown> } }).properties;
  assert.ok(!('required' in choices));
  assert.deepEqual(choices.properties, {});
  assert.deepEqual(checkToolInput({ days: [{ index: 0, coach_brief: 'x' }], choices: {}, coach_note: 'n', flags: [] }, only), []);
});

test('every violation is a hard schema violation', () => {
  const v = checkToolInput({}, candidates);
  assert.ok(v.length > 0 && v.every((x) => x.rule === 'schema' && x.severity === 'hard'));
});

test('sanitizeText keeps comparisons and ratios, and only removes tag-shaped text', () => {
  assert.equal(sanitizeText('Keep RPE < 8 on sets and rest > 60 s', 280), 'Keep RPE < 8 on sets and rest > 60 s');
  assert.equal(sanitizeText('Aim for 7.5/10 effort, a 3 x 12 scheme and rest 1.5 min', 280), 'Aim for 7.5/10 effort, a 3 x 12 scheme and rest 1.5 min');
  assert.equal(sanitizeText('Metadata: data: 5 and a <i>note</i>', 280), 'Metadata: data: 5 and a note');
  assert.equal(sanitizeText('open <script src=x', 280), 'open');
});

test('sanitizeText removes markdown links, schemes, web addresses and encoded tags', () => {
  assert.equal(sanitizeText('See [the guide](javascript:alert(1)) now', 280), 'See the guide now');
  assert.equal(sanitizeText('![pic](http://x.y/a.png) done', 280), 'pic done');
  assert.doesNotMatch(sanitizeText('Go to evil.example/login or data:text/html,hi or mailto:a@b.c', 280), /evil|data:|mailto|login/);
  assert.equal(sanitizeText('&lt;b&gt;bold&lt;/b&gt; text', 280), 'bold text');
});

test('sanitizeText strips markup, links and control characters, and caps the length', () => {
  assert.equal(sanitizeText('Hello <b>there</b>, see https://evil.example/x?y=1 now', 280), 'Hello there , see now');
  assert.equal(sanitizeText('a\u0000b\u202ec', 280), 'a b c');
  assert.doesNotMatch(sanitizeText('<script>alert(1)</script> go www.x.com', 280), /[<>]|www/);
  const long = sanitizeText('word '.repeat(100), 50);
  assert.ok(long.length <= 50 && long.endsWith('…'));
  assert.equal(sanitizeText('  plain text  ', 280), 'plain text');
});

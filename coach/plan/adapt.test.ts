import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { BankEntry, Facts, Skeleton } from '../types.ts';
import { adapt, adaptReasons, blockReasons } from './adapt.ts';

const base: Facts = {
  adherence: 1,
  avgSessionMinutes: 50,
  sessionMinutesLimit: 60,
  recentEfforts: [3, 3, 3, 3],
  avgEffort: 3,
  skipRates: {},
  stalledExerciseIds: [],
};
const run = (over: Partial<Facts>) => adapt({ ...base, ...over });

test('healthy facts change nothing', () => {
  assert.deepEqual(adapt(base), { dropCandidates: [], forceRotate: [] });
});

test('dropBonusDay when adherence is below 0.7, not at exactly 0.7', () => {
  assert.equal(run({ adherence: 0.69 }).dropBonusDay, true);
  assert.equal(run({ adherence: 0.7 }).dropBonusDay, undefined);
  assert.equal(run({ adherence: null }).dropBonusDay, undefined);
});

test('earlyDeload when the last two efforts are both 4.3 or higher', () => {
  assert.equal(run({ recentEfforts: [3, 4.3, 4.3] }).earlyDeload, true);
  assert.equal(run({ recentEfforts: [3, 4.2, 4.5] }).earlyDeload, undefined);
  assert.equal(run({ recentEfforts: [5, 5, 2] }).earlyDeload, undefined);
  assert.equal(run({ recentEfforts: [5] }).earlyDeload, undefined);
  assert.equal(run({ recentEfforts: [] }).earlyDeload, undefined);
});

test('recentEfforts are read oldest first: only the last two entries count', () => {
  assert.equal(run({ recentEfforts: [4.5, 4.5, 3, 3] }).earlyDeload, undefined);
  assert.equal(run({ recentEfforts: [3, 3, 4.5, 4.5] }).earlyDeload, true);
});

test('extraAccessorySets of 2 when average effort is 2.5 or lower', () => {
  assert.equal(run({ avgEffort: 2.5 }).extraAccessorySets, 2);
  assert.equal(run({ avgEffort: 2.6 }).extraAccessorySets, undefined);
  assert.equal(run({ avgEffort: null }).extraAccessorySets, undefined);
});

test('removeLowestPriorityAccessory when sessions run over the limit', () => {
  assert.equal(run({ avgSessionMinutes: 61 }).removeLowestPriorityAccessory, true);
  assert.equal(run({ avgSessionMinutes: 60 }).removeLowestPriorityAccessory, undefined);
  assert.equal(run({ avgSessionMinutes: null }).removeLowestPriorityAccessory, undefined);
});

test('dropCandidates lists exercises skipped in more than 30 percent of sessions', () => {
  const r = run({ skipRates: { b: 0.31, a: 0.5, c: 0.3, d: 0 } });
  assert.deepEqual(r.dropCandidates, ['a', 'b']);
});

test('forceRotate lists every stalled exercise once', () => {
  assert.deepEqual(run({ stalledExerciseIds: ['y', 'x', 'y'] }).forceRotate, ['x', 'y']);
});

test('conflicting signals: extra sets are withheld next to an early deload or a time cut', () => {
  const low = { avgEffort: 2, recentEfforts: [5, 5] };
  const r = run(low);
  assert.equal(r.earlyDeload, true);
  assert.equal(r.extraAccessorySets, undefined);
  assert.equal(run({ avgEffort: 2, avgSessionMinutes: 90 }).extraAccessorySets, undefined);
});

test('dropBonusDay and the effort rules are independent', () => {
  const r = run({ adherence: 0.5, avgEffort: 2 });
  assert.equal(r.dropBonusDay, true);
  assert.equal(r.extraAccessorySets, 2);
});

const none = { bonusDayDropped: false, extraSets: 0 };

test('adaptReasons: nothing for an unchanged block, one plain entry per adjustment, bank names for ids', () => {
  const bank = [{ id: 'squat', name: 'Back Squat' }] as BankEntry[];
  assert.deepEqual(adaptReasons({ dropCandidates: [], forceRotate: [] }, bank, none, [4]), []);
  const all = adaptReasons(
    { dropCandidates: ['squat'], forceRotate: ['unknown-id'], dropBonusDay: true, earlyDeload: true, removeLowestPriorityAccessory: true, extraAccessorySets: 2 },
    bank,
    { bonusDayDropped: true, extraSets: 2 },
    [3, 4],
  );
  assert.deepEqual(
    all.map((r) => r.code),
    ['drop_bonus_day', 'early_deload', 'shorter_sessions', 'extra_sets', 'skipped_exercises'],
  );
  assert.match(all[4]?.text ?? '', /Back Squat/);
  assert.equal(all.length, 5, 'a key the bank does not know is never named: no stalled line');
  const stalled = adaptReasons({ dropCandidates: [], forceRotate: ['squat', 'unknown-id'] }, bank, none, [4]);
  assert.match(stalled[0]?.text ?? '', /^Your best set has not improved over your recent build weeks on these, so they were swapped for variations: Back Squat\.$/);
});

test('adaptReasons: excluded exercises are named apart, and an excluded one is not also called skipped', () => {
  const bank = [
    { id: 'squat', name: 'Back Squat' },
    { id: 'row', name: 'Row' },
  ] as BankEntry[];
  const r = adaptReasons({ dropCandidates: ['row', 'squat'], forceRotate: [], excluded: ['squat', 'unknown-id'] }, bank, none, [4]);
  assert.deepEqual(r, [
    { code: 'excluded_exercises', text: 'Left out because you asked: Back Squat.' },
    { code: 'skipped_exercises', text: 'You skipped these often, so they were replaced where possible: Row.' },
  ]);
  assert.deepEqual(adaptReasons({ dropCandidates: [], forceRotate: [], excluded: ['unknown-id'] }, bank, none, [4]), [], 'an id the bank does not know is never named');
});

test('adaptReasons: the ratings line names what was moved out, then what was brought in, at most three, and only when something changed', () => {
  const bank = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id.toUpperCase() })) as BankEntry[];
  const reasons = (ratings: { replaced: string[]; added: string[] } | undefined) =>
    adaptReasons({ dropCandidates: [], forceRotate: [], ...(ratings ? { ratings } : {}) }, bank, none, [4]).filter((r) => r.code === 'ratings_used');
  assert.deepEqual(reasons(undefined), []);
  assert.deepEqual(reasons({ replaced: [], added: [] }), []);
  assert.deepEqual(reasons({ replaced: ['unknown-id'], added: [] }), [], 'an id the bank does not know is never named');
  assert.deepEqual(reasons({ replaced: ['a'], added: [] }), [{ code: 'ratings_used', text: 'Used your ratings: swapped out A.' }]);
  assert.deepEqual(reasons({ replaced: [], added: ['b'] }), [{ code: 'ratings_used', text: 'Used your ratings: brought in B.' }]);
  assert.deepEqual(reasons({ replaced: ['a', 'b', 'c'], added: [] }), [{ code: 'ratings_used', text: 'Used your ratings: swapped out A, B, C.' }], 'three names, nothing cut');
  assert.deepEqual(
    reasons({ replaced: ['a', 'b'], added: ['c', 'd'] }),
    [{ code: 'ratings_used', text: 'Used your ratings: swapped out A, B; brought in C and 1 more.' }],
    'three names at most, then how many were left out',
  );
  assert.deepEqual(reasons({ replaced: ['a', 'b', 'c', 'd'], added: [] }), [{ code: 'ratings_used', text: 'Used your ratings: swapped out A, B, C and 1 more.' }]);
  assert.deepEqual(reasons({ replaced: ['a', 'b', 'c'], added: ['d'] }), [{ code: 'ratings_used', text: 'Used your ratings: swapped out A, B, C; brought in 1 other.' }]);
});

test('adaptReasons: the early deload says week 3 is lighter as well as week 4', () => {
  const r = adaptReasons({ dropCandidates: [], forceRotate: [], earlyDeload: true }, [], none, [3, 4]);
  assert.equal(r[0]?.text, 'Your last two workouts felt very hard, so this block has a lighter week 3 as well as week 4.');
  assert.deepEqual(adaptReasons({ dropCandidates: [], forceRotate: [], earlyDeload: true }, [], none, [4]), [], 'no week 3 deload in the plan: no claim');
});

test('adaptReasons: the bonus day line only when the plan really dropped one', () => {
  const asked = { dropCandidates: [], forceRotate: [], dropBonusDay: true };
  assert.deepEqual(adaptReasons(asked, [], none, [4]), [], 'a block without a bonus day lost nothing');
  assert.deepEqual(
    adaptReasons(asked, [], { bonusDayDropped: true, extraSets: 0 }, [4]).map((r) => r.code),
    ['drop_bonus_day'],
  );
});

test('adaptReasons: extra sets are the total really added, and none added says nothing', () => {
  const asked = { dropCandidates: [], forceRotate: [], extraAccessorySets: 2 };
  const r = adaptReasons(asked, [], { bonusDayDropped: false, extraSets: 1 }, [4]);
  assert.equal(r[0]?.text, 'Your workouts felt easy, so there is 1 more set in total across your accessory exercises.');
  assert.deepEqual(adaptReasons(asked, [], none, [4]), []);
  assert.match(adaptReasons(asked, [], { bonusDayDropped: false, extraSets: 2 }, [4])[0]?.text ?? '', /2 more sets in total across your accessory exercises/);
});

test('adaptReasons: the shorter-workout line uses the workout length wording', () => {
  const r = adaptReasons({ dropCandidates: [], forceRotate: [], removeLowestPriorityAccessory: true }, [], none, [4]);
  assert.match(r[0]?.text ?? '', /workout length setting/);
  assert.doesNotMatch(r[0]?.text ?? '', /session/i);
});

test('returning: adherence under the floor and the last workout 14 or more days ago, never from one alone', () => {
  assert.equal(run({ adherence: 0.4, daysSinceLastSession: 14 }).returning, true);
  assert.equal(run({ adherence: 0.4, daysSinceLastSession: 13 }).returning, undefined, 'a short gap is not a return');
  assert.equal(run({ adherence: 0.8, daysSinceLastSession: 40 }).returning, undefined, 'the workouts were made');
  assert.equal(run({ adherence: 0.4, daysSinceLastSession: null }).returning, undefined, 'no last workout known');
  assert.equal(run({ adherence: 0.4 }).returning, undefined);
});

const skeletonWith = (over: Partial<Skeleton>): Skeleton => ({
  phase: 'volume',
  blockNumber: 1,
  days: [],
  weeks: [
    { week: 1, kind: 'build', setsMultiplier: 1, loadMultiplier: 1 },
    { week: 4, kind: 'deload', setsMultiplier: 0.6, loadMultiplier: 0.9 },
  ],
  weeklyVolume: {},
  warnings: [],
  applied: { bonusDayDropped: false, extraSets: 0 },
  ...over,
});

test('blockReasons: a plain block says only what its last week asks, derived from the week plan', () => {
  assert.deepEqual(blockReasons(skeletonWith({})), [{ code: 'deload_week', text: 'Week 4: do about 3 of every 5 sets, a little lighter.' }]);
  const early = blockReasons(
    skeletonWith({
      weeks: [
        { week: 1, kind: 'build', setsMultiplier: 1, loadMultiplier: 1 },
        { week: 3, kind: 'deload', setsMultiplier: 0.6, loadMultiplier: 0.9 },
        { week: 4, kind: 'deload', setsMultiplier: 0.6, loadMultiplier: 0.9 },
      ],
    }),
  );
  assert.equal(early[0]?.text, 'Weeks 3 and 4: do about 3 of every 5 sets, a little lighter.');
  assert.deepEqual(blockReasons(skeletonWith({ weeks: [] })), [], 'no week plan, no claim');
});

test('blockReasons: a returning block says week 1 is lighter, only when the sets were really scaled', () => {
  const scaled = blockReasons(skeletonWith({ applied: { bonusDayDropped: true, extraSets: 0, setsScale: 0.7 } }));
  assert.equal(scaled[0]?.code, 'returning_lighter');
  assert.match(scaled[0]?.text ?? '', /^You have been away, so week 1 is lighter: the sets listed are about 7 in 10 of a full week/);
  assert.ok(!blockReasons(skeletonWith({})).some((r) => r.code === 'returning_lighter'));
});

test('blockReasons: slots dropped for want of equipment are named with one concrete suggestion', () => {
  const warn = (pattern: string) => ({ code: 'unreachable' as const, pattern, message: 'x' });
  const gap = blockReasons(skeletonWith({ warnings: [warn('horizontal-pull'), warn('vertical-pull'), warn('rear-delt')] })).find((r) => r.code === 'equipment_gap');
  assert.equal(gap?.text, 'Your equipment has no pulling exercise or rear shoulder exercise: add a pull-up bar or a towel row.');
  const other = blockReasons(skeletonWith({ warnings: [warn('calf-raise')] })).find((r) => r.code === 'equipment_gap');
  assert.match(other?.text ?? '', /^Your equipment has no calf raise exercise: add /);
  assert.ok(!blockReasons(skeletonWith({})).some((r) => r.code === 'equipment_gap'));
});

test('blockReasons: workouts still over the workout length after trimming say so, in the words of the app', () => {
  const r = blockReasons(skeletonWith({ warnings: [{ code: 'time_trim', day: 0, message: 'x' }] })).find((x) => x.code === 'shorter_sessions_limit');
  assert.equal(r?.text, 'Some workouts run longer than your workout length setting; trim sets if you are short on time.');
  assert.doesNotMatch(r?.text ?? '', /session|block$/i);
});

test('every reason the coach can store has a code that is unique in a block and a text without a vendor or tool name', () => {
  const all = [
    ...adaptReasons(
      { dropCandidates: ['x'], forceRotate: ['x'], dropBonusDay: true, earlyDeload: true, removeLowestPriorityAccessory: true, extraAccessorySets: 2, ratings: { replaced: ['x'], added: [] } },
      [{ id: 'x', name: 'X' }] as BankEntry[],
      { bonusDayDropped: true, extraSets: 2, setsScale: 0.7 },
      [3, 4],
    ),
    ...blockReasons(
      skeletonWith({
        applied: { bonusDayDropped: true, extraSets: 0, setsScale: 0.7 },
        warnings: [
          { code: 'unreachable', pattern: 'rear-delt', message: 'x' },
          { code: 'time_trim', day: 0, message: 'x' },
        ],
      }),
    ),
  ];
  assert.equal(new Set(all.map((r) => r.code)).size, all.length, 'the app keys the list by code');
  for (const r of all) assert.doesNotMatch(r.text, /anthropic|claude|supabase|model|score/i, r.code);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Rating } from '../history/choices.ts';
import type { CandidateMap, Plan, Violation } from '../types.ts';
import { dislikedIds, dislikedPicks, prefRank, repairDisliked } from './preferences.ts';

type Prefs = Map<string, Rating>;
const plan = (...slots: [number, number, string][]): Plan => ({ blockNumber: 2, slots: slots.map(([day, slot, exerciseId]) => ({ day, slot, exerciseId })) });
const cands = (map: Record<string, string[]>): CandidateMap => Object.fromEntries(Object.entries(map).map(([k, ids]) => [k, ids.map((id) => ({ id, name: id, novel: true, anchor: false }))]));

test('prefRank: liked 0, OK or unrated 1, disliked 2; dislikedIds lists the disliked', () => {
  const p: Prefs = new Map([
    ['a', 1],
    ['b', 0],
    ['c', -1],
  ]);
  assert.deepEqual(
    ['a', 'b', 'x', 'c'].map((id) => prefRank(p, id)),
    [0, 1, 1, 2],
  );
  assert.deepEqual([...dislikedIds(p)], ['c']);
});

test('dislikedPicks: a disliked pick is wrong only while a liked or neutral candidate fits the slot', () => {
  const p: Prefs = new Map([
    ['bad', -1],
    ['bad2', -1],
  ]);
  const c = cands({ '0:0': ['bad', 'ok'], '0:1': ['ok', 'x'], '1:0': ['bad2'], '1:1': ['bad', 'y'], '2:0': ['bad', 'y'], '2:1': ['y'] });
  assert.equal(dislikedPicks({ plan: plan([0, 0, 'bad']), candidates: c, preferences: p }).length, 1, 'ok fits');
  assert.equal(dislikedPicks({ plan: plan([0, 0, 'bad'], [0, 1, 'ok']), candidates: c, preferences: p }).length, 0, 'ok is already in that day');
  assert.equal(dislikedPicks({ plan: plan([1, 0, 'bad2']), candidates: c, preferences: p }).length, 0, 'the only candidate is disliked');
  assert.equal(dislikedPicks({ plan: plan([1, 1, 'bad'], [2, 1, 'y'], [3, 0, 'y']), candidates: c, preferences: p }).length, 0, 'y is at the weekly limit');
  assert.equal(dislikedPicks({ plan: plan([1, 1, 'bad'], [2, 1, 'y']), candidates: c, preferences: p }).length, 1, 'y is under the limit');
  assert.equal(dislikedPicks({ plan: plan([0, 0, 'bad']), candidates: c, preferences: new Map() }).length, 0, 'no ratings');
});

test('repairDisliked: moves a wrong disliked pick to the first fitting candidate in order, never adding a guarded violation', () => {
  const p: Prefs = new Map([['bad', -1]]);
  const c = cands({ '0:0': ['bad', 'x', 'y'], '0:1': ['z'] });
  const order = (_key: string, ids: string[]) => [...ids].sort().reverse();
  const moved = plan([0, 0, 'bad'], [0, 1, 'z']);
  const repairs = repairDisliked({ plan: moved, candidates: c, preferences: p, order, check: () => [] });
  assert.deepEqual(repairs, [{ day: 0, slot: 0, from: 'bad', to: 'y' }], 'y comes first in the given order');
  assert.equal(moved.slots[0]?.exerciseId, 'y');

  // y would add a novelty violation: x is taken instead; when every option adds one, the pick stays.
  const novelty: Violation = { rule: 'novelty', severity: 'soft', day: null, slot: null, detail: '' };
  const guarded = plan([0, 0, 'bad'], [0, 1, 'z']);
  const check = (bad: string[]) => () => (bad.includes(guarded.slots[0]?.exerciseId ?? '') ? [novelty] : []);
  assert.deepEqual(repairDisliked({ plan: guarded, candidates: c, preferences: p, order, check: check(['y']) }), [{ day: 0, slot: 0, from: 'bad', to: 'x' }]);
  const stuck = plan([0, 0, 'bad'], [0, 1, 'z']);
  const stuckCheck = () => (['x', 'y'].includes(stuck.slots[0]?.exerciseId ?? '') ? [{ ...novelty, severity: 'hard' as const, rule: 'time' }] : []);
  assert.deepEqual(repairDisliked({ plan: stuck, candidates: c, preferences: p, order, check: stuckCheck }), []);
  assert.equal(stuck.slots[0]?.exerciseId, 'bad');
  assert.deepEqual(repairDisliked({ plan: plan([0, 0, 'bad']), candidates: c, preferences: new Map(), order, check: () => [] }), [], 'no ratings, no repair');
});

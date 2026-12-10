import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { makeHistory } from '../fixtures.ts';
import type { Rating } from '../history/choices.ts';
import type { CandidateMap, Plan } from '../types.ts';
import { ratingsUsed } from './ratingsUsed.ts';

const bank = loadBank();
// Six lateral raises: real bank entries, so the rank without ratings is the real one.
const [a, b, c, d, e, f] = bank.filter((x) => x.pattern === 'lateral-delt').map((x) => x.id) as [string, string, string, string, string, string];
const plan = (...slots: [number, number, string][]): Plan => ({ blockNumber: 6, slots: slots.map(([day, slot, exerciseId]) => ({ day, slot, exerciseId })) });
const cands = (map: Record<string, string[]>): CandidateMap => Object.fromEntries(Object.entries(map).map(([k, ids]) => [k, ids.map((id) => ({ id, name: id, novel: true, anchor: false }))]));
// The newest coach block had a in 0:0 and b in 0:1; an older one used e (so e is not novel).
const history = makeHistory([
  { number: 5, ids: [a, b] },
  { number: 2, ids: [e] },
]);
const candidates = cands({ '0:0': [c, d, e], '0:1': [d, f, e] });

test('ratingsUsed: a disliked exercise or a released anchor that left the plan is swapped out; one still in the plan is not', () => {
  const p = new Map<string, Rating>([
    [a, -1],
    [b, -1],
  ]);
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, c], [0, 1, d]), candidates, history, bank, preferences: p }), { replaced: [a, b], added: [] });
  // Moved to another slot: b now in 0:0, so it did not leave the plan and is not named.
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, b], [0, 1, d]), candidates, history, bank, preferences: p }), { replaced: [a], added: [] }, 'moved, not swapped out');
  // A released anchor is named once it left the plan, even with no rating in this map.
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, c], [0, 1, b]), candidates, history, bank, preferences: new Map(), releasedAnchors: [a] }).replaced, [a]);
});

test('ratingsUsed: a liked pick is brought in only when it would not have won its slot without the rating', () => {
  // e was used before: c and d rank better without ratings, so a liked e won only through its rating.
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, e], [0, 1, d]), candidates, history, bank, preferences: new Map([[e, 1]]) }).added, [e]);
  // Rotation-only change: a in 0:0 rotated to c, the only never-used candidate of the slot (e was used), so c is
  // the single best without its rating and rotation alone explains it.
  const alone = cands({ '0:0': [c, e], '0:1': [d, f] });
  assert.deepEqual(
    ratingsUsed({ plan: plan([0, 0, c], [0, 1, d]), candidates: alone, history, bank, preferences: new Map([[c, 1]]) }),
    { replaced: [], added: [] },
    'a liked pick rotation would have chosen anyway is not credited',
  );
  // Kept in the same slot as the newest block: not brought in.
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, a], [0, 1, d]), candidates: cands({ '0:0': [a, c] }), history, bank, preferences: new Map([[a, 1]]) }).added, []);
});

test('ratingsUsed: nothing without a previous coach block', () => {
  const p = new Map<string, Rating>([
    [a, -1],
    [e, 1],
  ]);
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, e]), candidates, history: [], bank, preferences: p }), { replaced: [], added: [] });
  const legacy = makeHistory([{ number: 5, ids: [a, b], source: 'legacy' }]);
  assert.deepEqual(ratingsUsed({ plan: plan([0, 0, e]), candidates, history: legacy, bank, preferences: p, releasedAnchors: [a] }), { replaced: [], added: [] });
});

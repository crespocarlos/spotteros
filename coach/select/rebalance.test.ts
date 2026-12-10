import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { bandsFor, INJURY_GROUPS, MAX_PER_WEEK, WARMUP_MINUTES } from '../config.ts';
import { oneDaySkeleton, PROFILES } from '../fixtures.ts';
import type { Rating } from '../history/choices.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import { estimateMinutes } from '../plan/time.ts';
import { checkVolume, groupVolume } from '../plan/volume.ts';
import type { CandidateMap, Plan, Profile } from '../types.ts';
import { buildCandidates } from './candidates.ts';
import { dislikedPicks } from './preferences.ts';
import { rebalance } from './rebalance.ts';
import { prepareSkeleton } from './repair.ts';
import { realVolume, validatePlan } from './validate-plan.ts';

const bank = loadBank();
const profile = PROFILES.a as Profile;

function prepared(p: Profile = profile) {
  return prepareSkeleton({ skeleton: buildSkeleton({ profile: p, phase: 'volume', blockNumber: 11, bank }), profile: p, bank });
}

/** A plan that takes the candidate at `index` of every slot (-1 for the last). */
function planOf(candidates: CandidateMap, index: number): Plan {
  return {
    blockNumber: 11,
    slots: Object.entries(candidates).map(([k, list]) => ({ day: Number(k.split(':')[0]), slot: Number(k.split(':')[1]), exerciseId: (list.at(index) as { id: string }).id })),
  };
}

const gap = (plan: Plan, skeleton: ReturnType<typeof prepared>['skeleton'], p: Profile = profile) =>
  checkVolume(groupVolume(realVolume(plan, bank, skeleton)), bandsFor(p)).reduce((n, m) => n + Math.max(m.min - m.volume, m.volume - m.max), 0);

test('sets move until the weekly volume of the real exercises is nearer, or inside, its bands', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, -1);
  const before = gap(plan, skeleton);
  const out = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: false });
  assert.ok(before > 0, 'the plan starts out of band');
  assert.ok(gap(out.plan, out.skeleton) < before, 'and ends nearer');
});

test('with swaps allowed the volume gets at least as close as with sets alone', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, -1);
  const sets = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: false });
  const swaps = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: true });
  assert.ok(gap(swaps.plan, swaps.skeleton) <= gap(sets.plan, sets.skeleton));
});

test('without swaps the exercises are exactly the ones given', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, 0);
  const out = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: false });
  assert.deepEqual(out.plan.slots, plan.slots);
});

test('swaps stay among the candidates and keep one use a day and at most two a week', () => {
  const { skeleton, candidates } = prepared();
  const out = rebalance({ skeleton, plan: planOf(candidates, -1), candidates, profile, bank, allowSwaps: true });
  for (const p of out.plan.slots) assert.ok(candidates[`${p.day}:${p.slot}`]?.some((c) => c.id === p.exerciseId));
  const uses = new Map<string, number>();
  for (const p of out.plan.slots) uses.set(p.exerciseId, (uses.get(p.exerciseId) ?? 0) + 1);
  assert.ok([...uses.values()].every((n) => n <= MAX_PER_WEEK));
  for (const d of out.skeleton.days) {
    const ids = out.plan.slots.filter((p) => p.day === d.index).map((p) => p.exerciseId);
    assert.equal(new Set(ids).size, ids.length, d.title);
  }
});

test('a main lift is never given more sets, no slot goes past four or under its floor, and the day stays in its time budget', () => {
  const { skeleton, candidates } = prepared();
  const out = rebalance({ skeleton, plan: planOf(candidates, 0), candidates, profile, bank, allowSwaps: true });
  const budget = profile.session_minutes - WARMUP_MINUTES;
  out.skeleton.days.forEach((day, d) => {
    day.slots.forEach((slot, s) => {
      const was = skeleton.days[d]?.slots[s];
      assert.ok(was);
      if (slot.role === 'main') assert.ok(slot.sets <= was.sets && slot.sets >= 3, `${day.title} main`);
      assert.ok(slot.sets >= 1 && slot.sets <= 4);
    });
    const orig = skeleton.days[d]?.estimatedMinutes ?? 0;
    assert.ok(day.estimatedMinutes <= Math.max(budget, orig) + 1e-9, `${day.title}: ${day.estimatedMinutes}`);
  });
});

test('the result is a valid plan with no hard violation and its volume warnings describe the real exercises', () => {
  const { skeleton, candidates } = prepared();
  const out = rebalance({ skeleton, plan: planOf(candidates, -1), candidates, profile, bank, allowSwaps: true });
  const violations = validatePlan({ plan: out.plan, skeleton: out.skeleton, candidates, profile, bank });
  assert.deepEqual(
    violations.filter((v) => v.severity === 'hard'),
    [],
  );
  const missed = violations.filter((v) => v.rule === 'volume').length;
  assert.equal(out.skeleton.warnings.filter((w) => w.code === 'volume_band').length, missed);
});

test('the input is not changed and the same input gives the same result', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, -1);
  const frozen = JSON.stringify({ skeleton, plan });
  const one = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: true });
  const two = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: true });
  assert.equal(JSON.stringify({ skeleton, plan }), frozen);
  assert.deepEqual(one, two);
});

test('when the equipment cannot reach a band the search stops and the miss stays a warning', () => {
  const bodyweight = PROFILES.c as Profile;
  const { skeleton, candidates } = prepared(bodyweight);
  const out = rebalance({ skeleton, plan: planOf(candidates, 0), candidates, profile: bodyweight, bank, allowSwaps: true });
  assert.ok(out.skeleton.warnings.some((w) => w.code === 'volume_band'));
});

/** A one-day skeleton with a plan that takes candidate `picks[i]` of slot i. */
function oneDay(slots: Parameters<typeof oneDaySkeleton>[0], p: Profile, picks: number[], tweak: (s: ReturnType<typeof oneDaySkeleton>) => void = () => {}) {
  const skeleton = oneDaySkeleton(slots);
  tweak(skeleton);
  const { candidates } = buildCandidates({ skeleton, profile: p, bank });
  const plan: Plan = { blockNumber: 5, slots: slots.map((_, i) => ({ day: 0, slot: i, exerciseId: candidates[`0:${i}`]?.[picks[i] ?? 0]?.id as string })) };
  return { skeleton, candidates, plan };
}

test('no exercise gets more than four sets from a move, three for an isolation exercise in a day with a main lift', () => {
  for (const key of ['a', 'c', 'd', 'e', 'f']) {
    const p = PROFILES[key] as Profile;
    const { skeleton, candidates } = prepared(p);
    const out = rebalance({ skeleton, plan: planOf(candidates, -1), candidates, profile: p, bank, allowSwaps: true });
    out.skeleton.days.forEach((day, d) => {
      const hasMain = day.slots.some((s) => s.role === 'main');
      day.slots.forEach((slot, s) => {
        const was = skeleton.days[d]?.slots[s]?.sets ?? 0;
        const cap = slot.role === 'isolation' && hasMain ? 3 : 4;
        assert.ok(slot.sets <= Math.max(cap, was), `${key} ${day.title} ${slot.pattern}: ${slot.sets} sets`);
      });
    });
  }
});

test('sets spread across the slots of a group before one is stacked', () => {
  const p = { ...(PROFILES.a as Profile), experience: 'intermediate' as const, goal: 'hypertrophy' as const };
  const min = bandsFor(p).Biceps.min;
  const start = Math.max(1, Math.floor((min - 2) / 2));
  const slots: Parameters<typeof oneDaySkeleton>[0] = [
    ['isolation', 'elbow-flexion', start],
    ['isolation', 'elbow-flexion', start],
  ];
  const { skeleton, candidates, plan } = oneDay(slots, p, [0, 1]);
  const out = rebalance({ skeleton, plan, candidates, profile: { ...p, session_minutes: 90 }, bank, allowSwaps: false });
  const [a, b] = out.skeleton.days[0]?.slots.map((x) => x.sets) ?? [0, 0];
  assert.ok((a ?? 0) + (b ?? 0) > 2 * start, 'sets were added');
  assert.ok(Math.abs((a ?? 0) - (b ?? 0)) <= 1, `${a} and ${b}: spread, not stacked`);
});

test('a strength or powerbuilding plan never tops up chest or shoulders with flyes or lateral raises while a press is in the week', () => {
  for (const goal of ['strength', 'powerbuilding'] as const) {
    const p = { ...profile, goal };
    const { skeleton, candidates } = prepared(p);
    const out = rebalance({ skeleton, plan: planOf(candidates, -1), candidates, profile: p, bank, allowSwaps: true });
    out.skeleton.days.forEach((day, d) => {
      day.slots.forEach((slot, s) => {
        if (slot.pattern === 'chest-fly' || slot.pattern === 'lateral-delt') assert.ok(slot.sets <= (skeleton.days[d]?.slots[s]?.sets ?? 0), `${goal} ${day.title} ${slot.pattern} got sets`);
      });
    });
  }
});

test('a move in a day over its budget is accepted when the day does not get longer: a set moves from a long rest to a short one in the same day', () => {
  const p: Profile = { ...(PROFILES.a as Profile), experience: 'beginner', goal: 'maintenance', session_minutes: 20 };
  // Biceps (curls) is over its band maximum and Back (one row) under its minimum; the day is far over budget, so no set can be added.
  const slots: Parameters<typeof oneDaySkeleton>[0] = [
    ['secondary', 'horizontal-pull', 3],
    ['isolation', 'elbow-flexion', 6],
  ];
  const { skeleton, candidates, plan } = oneDay(slots, p, [0, 0], (s) => {
    const day = s.days[0];
    if (day?.slots[0]) day.slots[0].restSeconds = 30;
    if (day?.slots[1]) day.slots[1].restSeconds = 300;
  });
  const before = skeleton.days[0]?.slots.reduce((n, x) => n + x.sets, 0) ?? 0;
  const out = rebalance({ skeleton, plan, candidates, profile: p, bank, allowSwaps: false });
  const [row, curl] = out.skeleton.days[0]?.slots.map((x) => x.sets) ?? [0, 0];
  assert.ok((row ?? 0) > 3, `the row got a set (${row})`);
  assert.ok((curl ?? 0) < 6, `the curl gave one up (${curl})`);
  assert.ok((out.skeleton.days[0]?.slots.reduce((n, x) => n + x.sets, 0) ?? 99) <= before, 'no set was added: the day is over budget');
});

test('a day over its budget is never pushed further over it', () => {
  const p: Profile = { ...(PROFILES.a as Profile), experience: 'beginner', goal: 'maintenance', session_minutes: 20 };
  const slots: Parameters<typeof oneDaySkeleton>[0] = [
    ['main', 'squat', 4],
    ['accessory', 'horizontal-pull', 3],
    ['accessory', 'vertical-pull', 3],
    ['isolation', 'elbow-flexion', 3],
  ];
  const { skeleton, candidates, plan } = oneDay(slots, p, [0, 0, 0, 0], (s) => {
    for (const slot of s.days[0]?.slots ?? []) slot.restSeconds = 180;
  });
  const out = rebalance({ skeleton, plan, candidates, profile: p, bank, allowSwaps: true });
  const ceiling = estimateMinutes(skeleton.days[0]?.slots ?? []);
  assert.ok((out.skeleton.days[0]?.estimatedMinutes ?? 99) <= ceiling + 1e-9, `${out.skeleton.days[0]?.estimatedMinutes} against ${ceiling}`);
});

test('an anchored slot is never swapped, even when a swap would help; a slot with one candidate has nothing to swap to', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, -1);
  const anchored = structuredClone(candidates);
  const keys = Object.keys(anchored).filter((k) => (anchored[k]?.length ?? 0) >= 3);
  assert.ok(keys.length > 5);
  const chosenAt = (k: string) => plan.slots.find((x) => `${x.day}:${x.slot}` === k)?.exerciseId;
  for (const k of keys) for (const c of anchored[k] ?? []) c.anchor = c.id === chosenAt(k);
  const out = rebalance({ skeleton, plan, candidates: anchored, profile, bank, allowSwaps: true });
  assert.deepEqual(out.plan.slots, plan.slots, 'every slot is flagged anchored: nothing moved');
  const single = structuredClone(candidates);
  for (const k of keys) single[k] = [(single[k] as { id: string }[]).find((c) => c.id === plan.slots.find((x) => `${x.day}:${x.slot}` === k)?.exerciseId) as never];
  assert.deepEqual(rebalance({ skeleton, plan, candidates: single, profile, bank, allowSwaps: true }).plan.slots, plan.slots);
});

test('with an injury the groups of that region are never raised above their band minimum', () => {
  for (const injury of ['shoulder', 'elbow', 'knee', 'lower-back'] as const) {
    const p = { ...profile, injuries: [injury] };
    const { skeleton, candidates } = prepared(p);
    const plan = planOf(candidates, 0);
    const before = groupVolume(realVolume(plan, bank, skeleton));
    const out = rebalance({ skeleton, plan, candidates, profile: p, bank, allowSwaps: true });
    const after = groupVolume(realVolume(out.plan, bank, out.skeleton));
    const bands = bandsFor(p);
    for (const g of INJURY_GROUPS[injury] ?? []) assert.ok(after[g] <= Math.max(bands[g].min, before[g]) + 1e-9, `${injury} ${g}: ${before[g]} to ${after[g]}, band minimum ${bands[g].min}`);
  }
});

test('ratings: a swap never puts a disliked exercise where a liked or neutral one fits', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, -1);
  const free = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: true });
  const swapped = free.plan.slots.filter((p, i) => p.exerciseId !== plan.slots[i]?.exerciseId);
  assert.ok(swapped.length > 0, 'without ratings the search swaps some slots');
  // Every candidate the plan does not hold is disliked: each of those swaps would now be a wrong disliked pick.
  const held = new Set(plan.slots.map((p) => p.exerciseId));
  const preferences = new Map<string, Rating>(Object.values(candidates).flatMap((list) => list.filter((c) => !held.has(c.id)).map((c): [string, -1] => [c.id, -1])));
  const out = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: true, preferences });
  assert.deepEqual(dislikedPicks({ plan: out.plan, candidates, preferences }), []);
  for (const p of out.plan.slots) assert.ok(!preferences.has(p.exerciseId), `${p.day}:${p.slot} took disliked ${p.exerciseId}`);
});

test('ratings: a liked exercise is never swapped for a less liked one', () => {
  const { skeleton, candidates } = prepared();
  const plan = planOf(candidates, -1);
  const preferences = new Map<string, Rating>(plan.slots.map((p): [string, 1] => [p.exerciseId, 1]));
  const out = rebalance({ skeleton, plan, candidates, profile, bank, allowSwaps: true, preferences });
  assert.deepEqual(
    out.plan.slots.map((p) => p.exerciseId),
    plan.slots.map((p) => p.exerciseId),
  );
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { MAX_PER_WEEK } from '../config.ts';
import { oneDaySkeleton, PROFILES, repeatedHistory, runPipeline } from '../fixtures.ts';
import type { Rating } from '../history/choices.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import type { BlockRecord, CandidateMap, Profile, Skeleton } from '../types.ts';
import { NoValidPlanError } from '../types.ts';
import { isStableMain } from './candidates.ts';
import { chooseDeterministic, seedFor } from './fallback.ts';
import { dislikedPicks } from './preferences.ts';
import { prepareSkeleton } from './repair.ts';

const bank = loadBank();
const a = PROFILES.a as Profile;

test('seedFor is a stable 32-bit hash that depends on both inputs', () => {
  assert.equal(seedFor('u1', 5), seedFor('u1', 5));
  assert.notEqual(seedFor('u1', 5), seedFor('u1', 6));
  assert.notEqual(seedFor('u1', 5), seedFor('u2', 5));
  const s = seedFor('u1', 5);
  assert.ok(Number.isInteger(s) && s >= 0 && s <= 0xffffffff);
});

test('the same input and seed give the same plan', () => {
  assert.deepEqual(runPipeline({ profile: a, seed: 42 }).result, runPipeline({ profile: a, seed: 42 }).result);
  assert.deepEqual(runPipeline({ profile: a, seed: 42, history: repeatedHistory() }).result, runPipeline({ profile: a, seed: 42, history: repeatedHistory() }).result);
});

test('with no history ties are broken by the seed: different seeds differ in at least one slot', () => {
  const ids = (seed: number) =>
    runPipeline({ profile: a, seed })
      .result.plan.slots.map((s) => s.exerciseId)
      .join(',');
  const outcomes = new Set([1, 2, 3, 4, 5, 6].map(ids));
  assert.ok(outcomes.size > 1, 'six seeds all gave the same plan');
});

test('a fully tied slot is not simply the first id', () => {
  const firstIds = runPipeline({ profile: a, seed: 1 }).candidates;
  const picked = (seed: number) => runPipeline({ profile: a, seed }).result.plan.slots;
  const notFirst = [1, 2, 3, 4, 5, 6, 7, 8].some((seed) =>
    picked(seed).some((p) => {
      const list = firstIds[`${p.day}:${p.slot}`];
      return list && list.length > 1 && list[0]?.id !== p.exerciseId;
    }),
  );
  assert.ok(notFirst);
});

test('the two uses of one pattern in a week are different exercises when the pool allows', () => {
  const { skeleton, result } = runPipeline({ profile: a });
  const byPattern = new Map<string, string[]>();
  for (const day of skeleton.days) {
    for (const slot of day.slots) {
      const id = result.plan.slots.find((p) => p.day === day.index && p.slot === slot.slot)?.exerciseId;
      if (id) byPattern.set(slot.pattern, [...(byPattern.get(slot.pattern) ?? []), id]);
    }
  }
  for (const [pattern, ids] of byPattern) {
    const poolSize = bank.filter((e) => e.pattern === pattern).length;
    if (ids.length > 1 && poolSize >= ids.length) assert.equal(new Set(ids).size, ids.length, pattern);
  }
});

test('never uses an exercise from the newest two blocks in a rotating slot that had 3 or more alternatives', () => {
  const history = repeatedHistory();
  const recent = new Set(history.slice(0, 2).flatMap((b) => b.exercises.map((e) => e.exerciseId)));
  const { skeleton, candidates, result } = runPipeline({ profile: a, history });
  for (const p of result.plan.slots) {
    const slot = skeleton.days[p.day]?.slots[p.slot];
    const options = (candidates[`${p.day}:${p.slot}`] ?? []).filter((c) => !recent.has(c.id));
    if (slot?.rotation === 'rotate' && options.length >= 1 && (candidates[`${p.day}:${p.slot}`]?.length ?? 0) >= 3) {
      assert.ok(!recent.has(p.exerciseId), `${p.exerciseId} in ${p.day}:${p.slot}`);
    }
  }
});

test('a plan with no hard violations is returned; volume outside a band comes back as a warning', () => {
  const { result, violations } = runPipeline({ profile: a });
  assert.ok(violations.every((v) => v.severity === 'soft'));
  assert.deepEqual(result.warnings, violations);
  assert.ok(result.warnings.every((w) => ['volume', 'novelty', 'weekly_repeat'].includes(w.rule)));
});

test('a hard rule that cannot be met throws NoValidPlanError listing the violations', () => {
  const base = buildSkeleton({ profile: a, phase: 'volume', blockNumber: 3, bank });
  const { skeleton, candidates } = prepareSkeleton({ skeleton: base, profile: a, bank });
  const key = `0:${(skeleton.days[0]?.slots.length ?? 1) - 1}`;
  const broken = { ...candidates };
  delete broken[key];
  assert.throws(
    () => chooseDeterministic({ skeleton, candidates: broken, profile: a, bank, seed: 1 }),
    (e: unknown) => e instanceof NoValidPlanError && e.violations.some((v) => v.rule === 'slot_filled' && v.severity === 'hard'),
  );
});

test('the result exposes the slots that were dropped as unreachable', () => {
  const run = runPipeline({ profile: PROFILES.d as Profile });
  assert.ok(run.result.unreachable.length > 0);
  assert.ok(run.result.unreachable.every((w) => w.code === 'unreachable' && w.pattern));
  assert.deepEqual(runPipeline({ profile: a }).result.unreachable, []);
});

test('a day whose only core slot nothing can fill throws', () => {
  const p: Profile = { ...a, equipment: ['floor_mat'] };
  const base = buildSkeleton({ profile: a, phase: 'volume', blockNumber: 3, bank });
  const day0 = base.days[0];
  assert.ok(day0);
  const onlyCarry = {
    ...day0,
    slots: [...day0.slots.filter((s) => s.role !== 'core'), { ...(day0.slots.at(-1) as (typeof day0.slots)[number]), pattern: 'carry', role: 'core' as const }].map((s, i) => ({ ...s, slot: i })),
  };
  const skeleton = { ...base, days: [onlyCarry, ...base.days.slice(1)] };
  const prepared = prepareSkeleton({ skeleton, profile: p, bank });
  assert.ok(
    prepared.unfillable.some((u) => u.pattern === 'carry'),
    'the carry slot stays, unfilled',
  );
  assert.throws(() => chooseDeterministic({ skeleton: prepared.skeleton, candidates: prepared.candidates, profile: p, bank, seed: 1 }), NoValidPlanError);
});

test('swaps repair novelty: against a history of the same exercises the plan changes most rotating slots', () => {
  const { violations } = runPipeline({ profile: a, history: repeatedHistory() });
  assert.ok(!violations.some((v) => v.rule === 'novelty' || v.rule === 'weekly_repeat'));
});

test('a beginner and a returning lifter get stable main lifts from the fallback; an intermediate may get a dip or an overhead press', () => {
  const mains = (profile: Profile, stableMains: boolean, returning = false) => {
    const planned = buildSkeleton({ profile, phase: 'volume', blockNumber: 3, bank, adjustments: returning ? { returning: true } : {} });
    const prepared = prepareSkeleton({ skeleton: planned, profile, bank, stableMains });
    const chosen = chooseDeterministic({ skeleton: prepared.skeleton, candidates: prepared.candidates, profile, bank, seed: 7 });
    return chosen.skeleton.days.flatMap((d) =>
      d.slots.filter((s) => s.role === 'main').map((s) => bank.find((e) => e.id === chosen.plan.slots.find((p) => p.day === d.index && p.slot === s.slot)?.exerciseId) as (typeof bank)[number]),
    );
  };
  const six = { ...a, days_min: 6, days_max: 6 };
  for (const [label, entries] of [
    ['beginner', mains({ ...six, experience: 'beginner' }, true)],
    ['returning', mains(six, true, true)],
  ] as const) {
    assert.ok(entries.length === 6, label);
    for (const e of entries) assert.ok(isStableMain(e), `${label}: ${e.id}`);
  }
  assert.ok(
    mains(six, false).some((e) => !isStableMain(e)),
    'without the rule the same week has a main lift that is not stable (an overhead press)',
  );
});

type Prefs = Map<string, Rating>;
const planWith = (history: BlockRecord[], preferences: Prefs, seed = 7) => {
  const base = buildSkeleton({ profile: a, phase: 'volume', blockNumber: 11, bank });
  const prepared = prepareSkeleton({ skeleton: base, profile: a, bank, history, preferences });
  const result = chooseDeterministic({ skeleton: prepared.skeleton, candidates: prepared.candidates, profile: a, bank, history, seed, preferences });
  return { candidates: prepared.candidates, result };
};

test('ratings: disliking every exercise the plan chose moves each slot to a liked or neutral candidate that fits', () => {
  for (const history of [[], repeatedHistory()]) {
    const before = planWith(history, new Map());
    const preferences: Prefs = new Map(before.result.plan.slots.map((p) => [p.exerciseId, -1]));
    const after = planWith(history, preferences);
    assert.deepEqual(dislikedPicks({ plan: after.result.plan, candidates: after.candidates, preferences }), [], 'no disliked pick while another candidate fits');
    const moved = after.result.plan.slots.filter((p) => !preferences.has(p.exerciseId)).length;
    assert.ok(moved > after.result.plan.slots.length / 2, `most slots moved away (${moved} of ${after.result.plan.slots.length})`);
  }
});

test('ratings: a liked candidate is chosen over a neutral one of the same novelty', () => {
  const before = planWith([], new Map());
  const inPlan = new Set(before.result.plan.slots.map((p) => p.exerciseId));
  const key = Object.keys(before.candidates).find((k) => (before.candidates[k] ?? []).filter((c) => !inPlan.has(c.id)).length >= 2) as string;
  assert.ok(key, 'a slot has unused alternatives');
  const other = before.candidates[key]?.find((c) => !inPlan.has(c.id))?.id as string;
  const after = planWith([], new Map([[other, 1]]));
  assert.ok(
    after.result.plan.slots.some((p) => p.exerciseId === other),
    `${other} is in the plan`,
  );
});

test('ratings: the liked or neutral exercise is taken again only under the weekly limit, then the disliked one', () => {
  const [ok, bad] = bank.filter((e) => e.pattern === 'lateral-delt' && e.roles.includes('isolation')).map((e) => e.id) as [string, string];
  // Each day ends with its own core exercise (one candidate each), so only the lateral raise can repeat.
  const fits = (e: (typeof bank)[number]) => e.roles.includes('core') && e.equipment.every((k) => a.equipment.includes(k));
  const corePattern = [...new Set(bank.filter(fits).map((e) => e.pattern))].find((p) => bank.filter((e) => fits(e) && e.pattern === p).length >= 3) as string;
  const cores = bank.filter((e) => fits(e) && e.pattern === corePattern).map((e) => e.id);
  assert.ok(cores.length >= 3, 'three core exercises of one pattern');
  const one = oneDaySkeleton([
    ['isolation', 'lateral-delt', 3],
    ['core', corePattern, 2],
  ]);
  const day0 = one.days[0] as Skeleton['days'][number];
  const skeleton: Skeleton = { ...one, days: [0, 1, 2].map((index) => ({ ...day0, index, title: `Day ${index + 1}` })) };
  const listOf = (ids: string[]) => ids.map((id) => ({ id, name: id, novel: true, anchor: false }));
  const candidates: CandidateMap = Object.fromEntries(
    [0, 1, 2].flatMap((d) => [
      [`${d}:0`, listOf([bad, ok])],
      [`${d}:1`, listOf([cores[d] as string])],
    ]),
  );
  const preferences: Prefs = new Map([[bad, -1]]);
  const r = chooseDeterministic({ skeleton, candidates, profile: a, bank, seed: 1, preferences });
  assert.deepEqual(
    r.plan.slots.filter((p) => p.slot === 0).map((p) => p.exerciseId),
    [ok, ok, bad],
    `${ok} twice (MAX_PER_WEEK = ${MAX_PER_WEEK}), then the disliked one`,
  );
  assert.ok(!r.warnings.some((w) => w.rule === 'weekly_repeat'));
  assert.deepEqual(dislikedPicks({ plan: r.plan, candidates, preferences }), []);
});

test('ratings: a slot whose only candidates are disliked is still filled', () => {
  const before = planWith([], new Map());
  const preferences: Prefs = new Map(Object.values(before.candidates).flatMap((list) => list.map((c): [string, -1] => [c.id, -1])));
  const after = planWith([], preferences);
  assert.equal(after.result.plan.slots.length, before.result.plan.slots.length);
  assert.deepEqual(dislikedPicks({ plan: after.result.plan, candidates: after.candidates, preferences }), []);
});

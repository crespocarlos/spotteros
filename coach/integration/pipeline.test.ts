import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { PROFILES, REPEATED_EXERCISES, repeatedHistory, runPipeline } from '../fixtures.ts';
import { blockedTags, historyContext } from '../select/candidates.ts';
import { changedFromHistory, noveltySlots } from '../select/validate-plan.ts';
import type { Profile } from '../types.ts';

const bank = loadBank();
const byId = new Map(bank.map((e) => [e.id, e]));
const repeated = new Set<string>(REPEATED_EXERCISES);
const cases = Object.entries(PROFILES).flatMap(([name, profile]) => [false, true].map((withHistory) => ({ name: `${name}${withHistory ? ' with history' : ''}`, profile, withHistory })));

test('every fixture, with and without history, gives a plan with no hard violation', () => {
  for (const { name, profile, withHistory } of cases) {
    const run = runPipeline({ profile, history: withHistory ? repeatedHistory() : [] });
    assert.ok(run.skeleton.days.length > 0, name);
    assert.deepEqual(
      run.violations.filter((v) => v.severity === 'hard'),
      [],
      name,
    );
    assert.equal(
      run.result.plan.slots.length,
      run.skeleton.days.reduce((n, d) => n + d.slots.length, 0),
      `${name}: every slot is filled`,
    );
  }
});

test('every chosen exercise respects the equipment, the avoid list and the injuries (recomputed from the bank)', () => {
  for (const { name, profile, withHistory } of cases) {
    const blocked = blockedTags(profile.injuries);
    const run = runPipeline({ profile, history: withHistory ? repeatedHistory() : [] });
    for (const p of run.result.plan.slots) {
      const e = byId.get(p.exerciseId);
      assert.ok(e, `${name} ${p.exerciseId}`);
      assert.ok(
        e.equipment.every((k) => profile.equipment.includes(k) && !profile.avoid_equipment.includes(k)),
        `${name} ${e.id}`,
      );
      assert.ok(!e.contra.some((t) => blocked.has(t)), `${name} ${e.id}`);
      assert.ok(
        run.candidates[`${p.day}:${p.slot}`]?.some((c) => c.id === e.id),
        `${name} ${e.id} is a candidate`,
      );
    }
  }
});

test('the same input and seed give the same plan for every fixture', () => {
  for (const { name, profile, withHistory } of cases) {
    const h = () => (withHistory ? repeatedHistory() : []);
    assert.deepEqual(runPipeline({ profile, history: h(), seed: 9 }).result, runPipeline({ profile, history: h(), seed: 9 }).result, name);
  }
});

test('different seeds give different plans on a fixture with equal top candidates', () => {
  const plans = new Set([1, 2, 3, 4, 5].map((seed) => JSON.stringify(runPipeline({ profile: PROFILES.a as Profile, seed }).result.plan)));
  assert.ok(plans.size > 1);
});

test('a bodyweight-only profile still fills every remaining slot, with main lifts at lower roles', () => {
  const run = runPipeline({ profile: PROFILES.c as Profile });
  for (const day of run.skeleton.days) assert.ok(day.slots.length > 0);
  const main = run.skeleton.days[0]?.slots.find((s) => s.role === 'main');
  assert.ok(main);
  const chosen = run.result.plan.slots.find((p) => p.day === 0 && p.slot === main.slot);
  assert.ok(chosen && !byId.get(chosen.exerciseId)?.roles.includes('main'));
  assert.ok(run.skeleton.warnings.some((w) => w.code === 'unreachable'));
});

test('a shoulder injury gets no overhead or shoulder-extension-loaded exercise anywhere in the plan', () => {
  const run = runPipeline({ profile: PROFILES.d as Profile });
  for (const p of run.result.plan.slots) {
    const tags = byId.get(p.exerciseId)?.contra ?? [];
    assert.ok(!tags.includes('overhead') && !tags.includes('shoulder-extension-loaded'), p.exerciseId);
  }
  const lost = run.skeleton.warnings.filter((w) => w.code === 'unreachable');
  assert.ok(lost.length > 0 && lost.every((w) => w.pattern && /loses? volume/.test(w.message)));
});

test('an injury sweep: no plan slot of any fixture-sized profile carries a blocked tag', () => {
  for (const injury of ['shoulder', 'elbow', 'wrist', 'lower-back', 'knee', 'hip', 'neck', 'other']) {
    const profile: Profile = { ...(PROFILES.a as Profile), days_min: 3, days_max: 4, injuries: [injury] };
    const run = runPipeline({ profile, history: repeatedHistory() });
    const blocked = blockedTags([injury]);
    for (const p of run.result.plan.slots) {
      assert.ok(!byId.get(p.exerciseId)?.contra.some((t) => blocked.has(t)), `${injury}: ${p.exerciseId}`);
    }
    assert.deepEqual(
      run.violations.filter((v) => v.severity === 'hard'),
      [],
      injury,
    );
  }
});

test('against a history where every block used the same 11 exercises, at least 60 percent of rotating slots change', () => {
  const history = repeatedHistory();
  const ctx = historyContext(history);
  for (const [name, profile] of Object.entries(PROFILES)) {
    const run = runPipeline({ profile, history });
    const rotating = noveltySlots(run.skeleton, run.candidates);
    assert.ok(rotating.length > 0, name);
    const changed = rotating.filter((key) => {
      const p = run.result.plan.slots.find((x) => `${x.day}:${x.slot}` === key);
      return p !== undefined && changedFromHistory(ctx, key, p.exerciseId);
    });
    assert.ok(changed.length / rotating.length >= 0.6, `${name}: ${changed.length}/${rotating.length}`);

    // None of the 11 in a rotating slot that had 3 or more other candidates (core pools included).
    for (const key of rotating) {
      const others = (run.candidates[key] ?? []).filter((c) => !repeated.has(c.id));
      const p = run.result.plan.slots.find((x) => `${x.day}:${x.slot}` === key);
      if (others.length >= 3) assert.ok(p && !repeated.has(p.exerciseId), `${name} ${key}: ${p?.exerciseId}`);
    }
  }
});

test('fixture (b), home dumbbells and bench: exact violations, no hard ones', () => {
  const run = runPipeline({ profile: PROFILES.b as Profile, history: repeatedHistory() });
  assert.deepEqual(
    run.violations.map((v) => `${v.severity}:${v.rule}`),
    [],
  );
  assert.deepEqual(
    run.skeleton.warnings.filter((w) => w.code === 'unreachable').map((w) => `${w.pattern}@${w.day}`),
    ['knee-flexion@0', 'knee-flexion@2'],
  );
  assert.deepEqual(
    run.warnings.filter((w) => w.code === 'unreachable').map((w) => `${w.pattern}@${w.day}`),
    ['knee-flexion@0', 'knee-flexion@2'],
  );
  assert.deepEqual(
    run.warnings.filter((w) => w.code === 'pool_starved').map((w) => `${w.pattern}@${w.day}`),
    ['squat@0', 'vertical-pull@0', 'vertical-push@1', 'horizontal-pull@1', 'rear-delt@1', 'elbow-extension@1', 'core-anti-rotation@1', 'squat@2', 'horizontal-pull@2', 'chest-fly@2'],
  );
});

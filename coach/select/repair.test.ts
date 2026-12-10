import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { oneDaySkeleton, PROFILES } from '../fixtures.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import type { Profile, Role, Skeleton } from '../types.ts';
import { buildCandidates, slotPool } from './candidates.ts';
import { chooseDeterministic } from './fallback.ts';
import { groupsTrainedBy, prepareSkeleton, repairSkeleton } from './repair.ts';

const bank = loadBank();
const plan = (p: Profile): Skeleton => buildSkeleton({ profile: p, phase: 'volume', blockNumber: 1, bank });

test('unfillable non-core slots are removed, slots renumbered from 0, minutes recomputed', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const day = skeleton.days[0];
  assert.ok(day);
  const target = day.slots.find((s) => s.role === 'isolation');
  assert.ok(target);
  const { skeleton: out } = repairSkeleton(skeleton, [{ day: 0, slot: target.slot, pattern: target.pattern, role: target.role }]);
  const repaired = out.days[0];
  assert.ok(repaired);
  assert.equal(repaired.slots.length, day.slots.length - 1);
  assert.deepEqual(
    repaired.slots.map((s) => s.slot),
    repaired.slots.map((_, i) => i),
  );
  assert.ok(repaired.estimatedMinutes < day.estimatedMinutes);
});

test('the input skeleton is not mutated and the result is deterministic', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const copy = JSON.stringify(skeleton);
  const u = [{ day: 1, slot: 4, pattern: 'rear-delt', role: 'isolation' as const }];
  const one = repairSkeleton(skeleton, u);
  assert.equal(JSON.stringify(skeleton), copy);
  assert.deepEqual(one, repairSkeleton(skeleton, u));
});

test('each removed slot leaves an unreachable warning naming the pattern and the groups that lose volume', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const slot = skeleton.days[1]?.slots.find((s) => s.pattern === 'rear-delt');
  assert.ok(slot);
  const { warnings, skeleton: out } = repairSkeleton(skeleton, [{ day: 1, slot: slot.slot, pattern: 'rear-delt', role: slot.role }]);
  assert.equal(warnings.length, 1);
  assert.equal(warnings[0]?.code, 'unreachable');
  assert.equal(warnings[0]?.pattern, 'rear-delt');
  assert.match(warnings[0]?.message ?? '', /Side\+Rear-Delts/);
  assert.ok(out.warnings.some((w) => w.code === 'unreachable'));
  assert.deepEqual(groupsTrainedBy('rear-delt', bank).includes('Back'), true);
});

test('a core slot is dropped when the day keeps another one, but a last core slot stays', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const cores = skeleton.days[0]?.slots.filter((s) => s.role === 'core') ?? [];
  assert.equal(cores.length, 2);
  const [c1, c2] = cores;
  assert.ok(c1 && c2);
  const one = repairSkeleton(skeleton, [{ day: 0, slot: c1.slot, pattern: c1.pattern, role: 'core' }]);
  assert.equal(one.skeleton.days[0]?.slots.filter((s) => s.role === 'core').length, 1);
  const both = repairSkeleton(skeleton, [
    { day: 0, slot: c1.slot, pattern: c1.pattern, role: 'core' },
    { day: 0, slot: c2.slot, pattern: c2.pattern, role: 'core' },
  ]);
  assert.equal(both.skeleton.days[0]?.slots.filter((s) => s.role === 'core').length, 2);
  assert.equal(both.warnings.length, 2);
  assert.match(both.warnings[0]?.message ?? '', /stays empty/);
});

test('weekly volume is recomputed after a slot is removed', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const slot = skeleton.days[0]?.slots.find((s) => s.pattern === 'lateral-delt');
  assert.ok(slot);
  const { skeleton: out } = repairSkeleton(skeleton, [{ day: 0, slot: slot.slot, pattern: 'lateral-delt', role: 'isolation' }]);
  assert.ok((out.weeklyVolume['Side-Delts'] ?? 0) < (skeleton.weeklyVolume['Side-Delts'] ?? 0));
});

test('no unfillable slots changes nothing', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const { skeleton: out, warnings } = repairSkeleton(skeleton, []);
  assert.deepEqual(out.days, skeleton.days);
  assert.deepEqual(warnings, []);
});

test('repairSkeleton uses the bank it is given for the muscle groups and the volume', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const slot = skeleton.days[1]?.slots.find((s) => s.pattern === 'rear-delt');
  assert.ok(slot);
  const real = bank.find((e) => e.pattern === 'rear-delt');
  assert.ok(real);
  const fake = [{ ...real, primary: ['Calves'], secondary: [] }];
  const u = [{ day: 1, slot: slot.slot, pattern: 'rear-delt', role: slot.role }];
  assert.match(repairSkeleton(skeleton, u, fake).warnings[0]?.message ?? '', /Calves/);
  assert.doesNotMatch(repairSkeleton(skeleton, u).warnings[0]?.message ?? '', /Calves/);
  assert.deepEqual(groupsTrainedBy('rear-delt', fake), ['Calves']);
});

test('the warning grammar follows the number of groups', () => {
  const skeleton = plan(PROFILES.a as Profile);
  const message = (pattern: string) => {
    const day = skeleton.days.find((d) => d.slots.some((s) => s.pattern === pattern));
    const slot = day?.slots.find((s) => s.pattern === pattern);
    assert.ok(day && slot, pattern);
    return repairSkeleton(skeleton, [{ day: day.index, slot: slot.slot, pattern, role: slot.role }]).warnings[0]?.message ?? '';
  };
  assert.match(message('lateral-delt'), / loses volume/);
  assert.match(message('horizontal-pull'), / lose volume/);
});

test('prepareSkeleton returns the unreachable warnings with the pool_starved ones', () => {
  const p = PROFILES.d as Profile;
  const prepared = prepareSkeleton({ skeleton: plan(p), profile: p, bank });
  const lost = prepared.warnings.filter((w) => w.code === 'unreachable');
  assert.ok(lost.length > 0 && lost.every((w) => w.pattern && /volume/.test(w.message)));
  assert.deepEqual(
    lost,
    prepared.skeleton.warnings.filter((w) => w.code === 'unreachable'),
  );
});

test('prepareSkeleton gives repairSkeleton the bank it was given', () => {
  const p = PROFILES.a as Profile;
  const noRearDelts = bank.filter((e) => e.pattern !== 'rear-delt');
  const prepared = prepareSkeleton({ skeleton: plan(p), profile: p, bank: noRearDelts });
  const lost = prepared.warnings.filter((w) => w.code === 'unreachable' && w.pattern === 'rear-delt');
  assert.ok(lost.length > 0);
  assert.ok(
    lost.every((w) => /no muscle group/.test(w.message)),
    'groups come from the given bank, which has no rear-delt entries',
  );
});

test('prepareSkeleton re-keys candidates to the renumbered slots', () => {
  const p = PROFILES.c as Profile;
  const skeleton = plan(p);
  const first = buildCandidates({ skeleton, profile: p, bank });
  assert.ok(first.unfillable.length > 0, 'a bodyweight profile cannot fill every slot');
  const prepared = prepareSkeleton({ skeleton, profile: p, bank });
  for (const day of prepared.skeleton.days) {
    for (const slot of day.slots) {
      const filled = (prepared.candidates[`${day.index}:${slot.slot}`]?.length ?? 0) > 0;
      const stillEmpty = prepared.unfillable.some((u) => u.day === day.index && u.slot === slot.slot);
      assert.ok(filled || stillEmpty, `${day.title} slot ${slot.slot}`);
    }
  }
  assert.ok(prepared.skeleton.warnings.some((w) => w.code === 'unreachable'));
});

test('exclusions: a main slot whose whole pool is excluded relaxes to secondary, then accessory, then becomes unreachable; the fallback never chooses an excluded exercise', () => {
  const profile = PROFILES.a as Profile;
  const skeleton = oneDaySkeleton([
    ['main', 'squat', 4],
    ['secondary', 'horizontal-push', 3],
    ['core', 'core-anti-extension', 2],
  ]);
  const ids = (role: Role, drop: ReadonlySet<string> = new Set()) => slotPool({ slot: { pattern: 'squat', role }, profile, bank, dropCandidates: drop }).entries.map((e) => e.id);
  const mains = new Set(bank.filter((e) => e.pattern === 'squat' && e.roles.includes('main')).map((e) => e.id));
  const relaxed = slotPool({ slot: { pattern: 'squat', role: 'main' }, profile, bank, dropCandidates: mains });
  assert.equal(relaxed.role, 'secondary', 'every main squat excluded: the secondary pool');
  assert.ok(relaxed.entries.length > 0 && relaxed.entries.every((e) => !mains.has(e.id)));
  const allSquats = new Set(bank.filter((e) => e.pattern === 'squat').map((e) => e.id));
  assert.deepEqual(ids('main', allSquats), [], 'every squat excluded: nothing at any role');

  const withSecondary = prepareSkeleton({ skeleton, profile, bank, dropCandidates: mains });
  const squatCandidates = withSecondary.candidates['0:0'] ?? [];
  assert.ok(squatCandidates.length > 0 && squatCandidates.every((c) => !mains.has(c.id)));
  const chosen = chooseDeterministic({ skeleton: withSecondary.skeleton, candidates: withSecondary.candidates, profile, bank, seed: 1 });
  assert.ok(
    chosen.plan.slots.every((p) => !mains.has(p.exerciseId)),
    'the fallback, its repair and its rebalance choose only from the filtered pools',
  );

  const none = prepareSkeleton({ skeleton, profile, bank, dropCandidates: allSquats });
  assert.ok(none.skeleton.warnings.some((w) => w.code === 'unreachable' && w.pattern === 'squat'));
  assert.ok(!none.skeleton.days[0]?.slots.some((s) => s.pattern === 'squat'), 'the slot was dropped');
  const fallback = chooseDeterministic({ skeleton: none.skeleton, candidates: none.candidates, profile, bank, seed: 1 });
  assert.ok(fallback.plan.slots.every((p) => !allSquats.has(p.exerciseId)));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank } from '../bank.ts';
import { bandsFor } from '../config.ts';
import { makeHistory, PROFILES } from '../fixtures.ts';
import { buildSkeleton } from '../plan/skeleton.ts';
import { checkVolume, groupVolume } from '../plan/volume.ts';
import type { CandidateMap, Plan, Profile, Skeleton } from '../types.ts';
import { prepareSkeleton } from './repair.ts';
import { realVolume, validatePlan } from './validate-plan.ts';

const bank = loadBank();
const byId = new Map(bank.map((e) => [e.id, e]));

interface Setup {
  profile: Profile;
  skeleton: Skeleton;
  candidates: CandidateMap;
  plan: Plan;
}

/** A plan from the first candidate of each slot, then swapped slot by slot until it is in band. */
function setup(profile: Profile = PROFILES.a as Profile): Setup {
  const base = buildSkeleton({ profile, phase: 'volume', blockNumber: 7, bank });
  const { skeleton, candidates } = prepareSkeleton({ skeleton: base, profile, bank });
  let slots = Object.entries(candidates).map(([key, list]) => {
    const [day, slot] = key.split(':').map(Number) as [number, number];
    return { day, slot, exerciseId: (list[0] as { id: string }).id };
  });
  const bands = bandsFor(profile);
  const gap = (s: typeof slots) => checkVolume(groupVolume(realVolume({ blockNumber: 7, slots: s }, bank, skeleton)), bands).reduce((n, m) => n + Math.max(m.min - m.volume, m.volume - m.max), 0);
  let best = gap(slots);
  for (let pass = 0; pass < 6 && best > 0; pass++) {
    for (let i = 0; i < slots.length; i++) {
      const s = slots[i] as (typeof slots)[number];
      for (const c of candidates[`${s.day}:${s.slot}`] ?? []) {
        const trial = slots.map((x, j) => (j === i ? { ...x, exerciseId: c.id } : x));
        const g = gap(trial);
        if (g < best) {
          slots = trial;
          best = g;
        }
      }
    }
  }
  return { profile, skeleton, candidates, plan: { blockNumber: 7, slots } };
}

const run = (s: Setup, over: Partial<Parameters<typeof validatePlan>[0]> = {}) => validatePlan({ plan: s.plan, skeleton: s.skeleton, candidates: s.candidates, profile: s.profile, bank, ...over });
const rules = (v: ReturnType<typeof run>) => v.map((x) => `${x.severity}:${x.rule}`);

const fixture = setup();

test('a valid plan has no violations', () => {
  assert.deepEqual(run(fixture), []);
});

test('block number', () => {
  const v = run(fixture, { plan: { ...fixture.plan, blockNumber: 8 } });
  assert.deepEqual(rules(v), ['hard:block_number']);
});

test('a missing slot is one hard violation naming the day and slot', () => {
  const [, ...rest] = fixture.plan.slots;
  const v = run(fixture, { plan: { ...fixture.plan, slots: rest } });
  const missing = v.filter((x) => x.rule === 'slot_filled');
  assert.equal(missing.length, 1);
  assert.equal(missing[0]?.severity, 'hard');
  assert.equal(missing[0]?.day, fixture.plan.slots[0]?.day);
  assert.equal(missing[0]?.slot, fixture.plan.slots[0]?.slot);
});

test('a slot filled twice, and a slot the skeleton does not have', () => {
  const first = fixture.plan.slots[0];
  assert.ok(first);
  const twice = run(fixture, { plan: { ...fixture.plan, slots: [...fixture.plan.slots, first] } });
  assert.ok(twice.some((x) => x.rule === 'slot_filled' && /filled 2 times/.test(x.detail)));
  const extra = run(fixture, { plan: { ...fixture.plan, slots: [...fixture.plan.slots, { day: 9, slot: 9, exerciseId: first.exerciseId }] } });
  assert.ok(extra.some((x) => x.rule === 'slot_filled' && x.day === 9));
});

test('an id outside the slot candidates, or outside the bank', () => {
  const [first, ...rest] = fixture.plan.slots;
  assert.ok(first);
  const stranger = bank.find((e) => !fixture.candidates[`${first.day}:${first.slot}`]?.some((c) => c.id === e.id) && e.pattern === 'carry');
  assert.ok(stranger);
  const out = run(fixture, { plan: { ...fixture.plan, slots: [{ ...first, exerciseId: stranger.id }, ...rest] } });
  assert.ok(out.some((x) => x.rule === 'from_candidates' && x.severity === 'hard'));
  const unknown = run(fixture, { plan: { ...fixture.plan, slots: [{ ...first, exerciseId: 'not-a-real-id' }, ...rest] } });
  assert.ok(unknown.some((x) => x.rule === 'from_candidates' && /not in the exercise bank/.test(x.detail)));
});

/** Swap slot 0 for `id`, and add it to that slot's candidates so only the rule under test fires. */
function swapped(id: string, profile: Profile): Setup {
  const first = fixture.plan.slots[0];
  assert.ok(first);
  const key = `${first.day}:${first.slot}`;
  return {
    ...fixture,
    profile,
    candidates: { ...fixture.candidates, [key]: [{ id, name: id, novel: true, anchor: false }] },
    plan: { ...fixture.plan, slots: [{ ...first, exerciseId: id }, ...fixture.plan.slots.slice(1)] },
  };
}

test('equipment the person lacks or avoids is a hard violation, recomputed from the bank', () => {
  const needsBarbell = bank.find((e) => e.equipment.includes('barbell'));
  assert.ok(needsBarbell);
  const noBarbell: Profile = { ...fixture.profile, avoid_equipment: ['barbell'] };
  const v = run(swapped(needsBarbell.id, noBarbell));
  assert.ok(v.some((x) => x.rule === 'equipment' && x.severity === 'hard' && /barbell/.test(x.detail)));
  assert.ok(!v.some((x) => x.rule === 'from_candidates'));
  const lacking: Profile = { ...fixture.profile, equipment: fixture.profile.equipment.filter((k) => k !== 'barbell') };
  assert.ok(run(swapped(needsBarbell.id, lacking)).some((x) => x.rule === 'equipment'));
});

test('an injury-blocked exercise fails injury, and fails from_candidates too when it is not a candidate', () => {
  const overhead = bank.find((e) => e.contra.includes('overhead') && e.equipment.every((k) => fixture.profile.equipment.includes(k)));
  assert.ok(overhead);
  const shoulder: Profile = { ...fixture.profile, injuries: ['shoulder'] };
  const onlyInjury = run(swapped(overhead.id, shoulder));
  assert.ok(onlyInjury.some((x) => x.rule === 'injury' && x.severity === 'hard'));
  assert.ok(!onlyInjury.some((x) => x.rule === 'from_candidates'));

  // Hand-edited plan against the real candidate lists (built without the injury): both rules fire.
  const first = fixture.plan.slots[0];
  assert.ok(first);
  const edited = run(fixture, {
    profile: shoulder,
    plan: { ...fixture.plan, slots: [{ ...first, exerciseId: overhead.id }, ...fixture.plan.slots.slice(1)] },
  });
  assert.ok(edited.some((x) => x.rule === 'injury'));
  assert.ok(edited.some((x) => x.rule === 'from_candidates'));
});

test('every injury tag is checked from the injury table', () => {
  const tagged = { shoulder: 'overhead', elbow: 'elbow-load', wrist: 'wrist-load', 'lower-back': 'lumbar-load', knee: 'deep-knee-flexion' } as const;
  for (const [injury, tag] of Object.entries(tagged)) {
    const entry = bank.find((e) => e.contra.includes(tag) && e.equipment.every((k) => fixture.profile.equipment.includes(k)));
    assert.ok(entry, tag);
    const v = run(swapped(entry.id, { ...fixture.profile, injuries: [injury] }));
    assert.ok(
      v.some((x) => x.rule === 'injury'),
      injury,
    );
  }
});

test('a day over the time budget is a hard violation unless the skeleton already warned about it', () => {
  const slow: Skeleton = {
    ...fixture.skeleton,
    days: fixture.skeleton.days.map((d, i) => (i === 0 ? { ...d, slots: d.slots.map((s) => ({ ...s, sets: s.sets + 4 })) } : d)),
  };
  const v = run(fixture, { skeleton: slow });
  assert.ok(v.some((x) => x.rule === 'time' && x.severity === 'hard' && x.day === 0));
  const warned: Skeleton = { ...slow, warnings: [{ code: 'time_trim', day: 0, message: 'over budget' }] };
  assert.ok(!run(fixture, { skeleton: warned }).some((x) => x.rule === 'time'));
});

test('core slots must come last in the day', () => {
  const swappedDays: Skeleton = {
    ...fixture.skeleton,
    days: fixture.skeleton.days.map((d, i) => (i === 0 ? { ...d, slots: [...d.slots.slice(-2), ...d.slots.slice(0, -2)].map((s, n) => ({ ...s, slot: n })) } : d)),
  };
  const v = run(fixture, { skeleton: swappedDays });
  assert.ok(v.some((x) => x.rule === 'core_last' && x.severity === 'hard' && x.day === 0));
  const noCore: Skeleton = { ...fixture.skeleton, days: fixture.skeleton.days.map((d, i) => (i === 0 ? { ...d, slots: d.slots.filter((s) => s.role !== 'core') } : d)) };
  assert.ok(run(fixture, { skeleton: noCore }).some((x) => x.rule === 'core_last'));
});

test('volume outside a band is a soft violation', () => {
  const naive: Plan = {
    ...fixture.plan,
    slots: Object.entries(fixture.candidates).map(([key, list]) => {
      const [day, slot] = key.split(':').map(Number) as [number, number];
      return { day, slot, exerciseId: (list[list.length - 1] as { id: string }).id };
    }),
  };
  const v = run(fixture, { plan: naive });
  assert.ok(v.every((x) => x.severity === 'soft'));
  const volume = v.filter((x) => x.rule === 'volume');
  const expected = checkVolume(groupVolume(realVolume(naive, bank, fixture.skeleton)), bandsFor(fixture.profile));
  assert.equal(volume.length, expected.length);
});

test('realVolume counts sets for the first primary and half for the other muscles', () => {
  const day = fixture.skeleton.days[0];
  assert.ok(day);
  const slot = day.slots[0];
  assert.ok(slot);
  const id = fixture.plan.slots.find((p) => p.day === 0 && p.slot === 0)?.exerciseId as string;
  const entry = byId.get(id);
  assert.ok(entry);
  const single: Plan = { blockNumber: 7, slots: [{ day: 0, slot: 0, exerciseId: id }] };
  const v = realVolume(single, bank, fixture.skeleton);
  assert.equal(v[entry.primary[0] as string], slot.sets + (entry.secondary.includes(entry.primary[0] as string) ? slot.sets * 0.5 : 0));
  for (const m of entry.secondary) assert.ok((v[m] ?? 0) >= slot.sets * 0.5);
});

test('fewer than 60 percent of rotating slots changed is a soft novelty violation', () => {
  const same = makeHistory([{ number: 6, source: 'coach', ids: [] }]);
  const first = same[0];
  assert.ok(first);
  first.exercises = fixture.plan.slots.map((p) => ({
    dayIndex: p.day,
    slotIndex: p.slot,
    exerciseId: p.exerciseId,
    role: 'accessory',
    pattern: 'p',
    sets: 3,
    repMin: 8,
    repMax: 10,
    restSeconds: 60,
  }));
  const v = run(fixture, { history: same });
  assert.ok(v.some((x) => x.rule === 'novelty' && x.severity === 'soft'));
  assert.ok(!run(fixture, { history: [] }).some((x) => x.rule === 'novelty'));
});

test('a slot the newest coach block did not have is compared with the recent exercises', () => {
  // The previous block used a different layout: its exercises sit in slots this plan does not have.
  const used = fixture.plan.slots.map((p) => p.exerciseId);
  const layout = makeHistory([{ number: 6, source: 'coach', ids: used }]);
  const first = layout[0];
  assert.ok(first);
  first.exercises = first.exercises.map((e, i) => ({ ...e, dayIndex: 9, slotIndex: i }));
  // Every exercise was used in the newest block, but in other slots: none of the picks is a change.
  const v = run(fixture, { history: layout });
  assert.ok(v.some((x) => x.rule === 'novelty' && x.severity === 'soft'));
});

test('an exercise used more than twice in the week is a soft violation', () => {
  const id = fixture.plan.slots[0]?.exerciseId as string;
  const three: Plan = { ...fixture.plan, slots: fixture.plan.slots.map((p, i) => (i < 3 ? { ...p, exerciseId: id } : p)) };
  const v = run(fixture, { plan: three });
  assert.ok(v.some((x) => x.rule === 'weekly_repeat' && x.severity === 'soft' && x.detail.includes(id)));
});

test('hard violations are listed before soft ones', () => {
  const v = run(fixture, { plan: { ...fixture.plan, blockNumber: 1, slots: fixture.plan.slots.map((p) => ({ ...p, exerciseId: fixture.plan.slots[0]?.exerciseId as string })) } });
  const firstSoft = v.findIndex((x) => x.severity === 'soft');
  assert.ok(firstSoft > 0 && v.slice(firstSoft).every((x) => x.severity === 'soft'));
});

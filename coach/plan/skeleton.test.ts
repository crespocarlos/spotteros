import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank, patternMuscles } from '../bank.ts';
import { bandsFor } from '../config.ts';
import type { Phase, ProfileInput, Skeleton } from '../types.ts';
import { buildSkeleton } from './skeleton.ts';
import { groupVolume } from './volume.ts';

const bank = loadBank();
const PHASES: Phase[] = ['volume', 'intensity', 'variation'];

const FIXTURES: Record<string, ProfileInput> = {
  a: { experience: 'intermediate', goal: 'powerbuilding', days_min: 3, days_max: 4, session_minutes: 60 },
  b: { experience: 'beginner', goal: 'general_fitness', days_min: 3, days_max: 3, session_minutes: 45 },
  c: { experience: 'advanced', goal: 'hypertrophy', days_min: 4, days_max: 4, session_minutes: 75 },
  d: { experience: 'intermediate', goal: 'hypertrophy', days_min: 2, days_max: 2, session_minutes: 60 },
  e: { experience: 'intermediate', goal: 'maintenance', days_min: 3, days_max: 3, session_minutes: 60 },
  f: { experience: 'intermediate', goal: 'hypertrophy', days_min: 7, days_max: 7, session_minutes: 90 },
};

function build(profile: ProfileInput, phase: Phase = 'volume', extra: Partial<Parameters<typeof buildSkeleton>[0]> = {}): Skeleton {
  return buildSkeleton({ profile, phase, blockNumber: 7, bank, ...extra });
}

test('same input twice gives deeply equal results with no dates or randomness', () => {
  for (const profile of Object.values(FIXTURES)) {
    const one = build(profile);
    const two = build(profile);
    assert.deepEqual(one, two);
    assert.doesNotMatch(JSON.stringify(one), /\d{4}-\d{2}-\d{2}/);
  }
});

test('core and bonus day counts follow the profile', () => {
  const count = (p: ProfileInput) => {
    const s = build(p);
    return { core: s.days.filter((d) => d.kind === 'core').length, bonus: s.days.filter((d) => d.kind === 'bonus').length };
  };
  assert.deepEqual(count(FIXTURES.a as ProfileInput), { core: 3, bonus: 1 });
  assert.deepEqual(count(FIXTURES.b as ProfileInput), { core: 3, bonus: 0 });
  assert.deepEqual(count(FIXTURES.c as ProfileInput), { core: 4, bonus: 0 });
  assert.deepEqual(count(FIXTURES.d as ProfileInput), { core: 2, bonus: 0 });
  assert.deepEqual(count(FIXTURES.f as ProfileInput), { core: 6, bonus: 1 });
  assert.deepEqual(count({ ...(FIXTURES.a as ProfileInput), days_min: 5, days_max: 5 }), { core: 5, bonus: 0 });
  assert.deepEqual(count({ ...(FIXTURES.a as ProfileInput), days_min: 5, days_max: 6 }), { core: 5, bonus: 1 });
  assert.deepEqual(count({ ...(FIXTURES.a as ProfileInput), days_min: 1, days_max: 1 }), { core: 1, bonus: 0 });
});

test('every day has a main or secondary lift first, ends with exactly two core slots, slots numbered from 0', () => {
  for (const profile of Object.values(FIXTURES)) {
    for (const phase of PHASES) {
      for (const day of build(profile, phase).days) {
        assert.deepEqual(
          day.slots.map((s) => s.slot),
          day.slots.map((_, i) => i),
        );
        if (day.kind === 'core') assert.ok(['main', 'secondary'].includes(day.slots[0]?.role ?? ''), day.title);
        const roles = day.slots.map((s) => s.role);
        assert.deepEqual(roles.slice(-2), ['core', 'core'], day.title);
        assert.equal(roles.filter((r) => r === 'core').length, 2, day.title);
      }
    }
  }
});

test('no day exceeds the time budget for 45 to 120 minute sessions, and protected slots survive', () => {
  for (const session_minutes of [45, 60, 75, 90, 120]) {
    for (const days of [1, 2, 3, 4]) {
      for (const phase of PHASES) {
        const profile: ProfileInput = { experience: 'intermediate', goal: 'hypertrophy', days_min: days, days_max: days + 1, session_minutes };
        const full = build({ ...profile, session_minutes: 999 }, phase);
        const s = build(profile, phase);
        for (const day of s.days) {
          assert.ok(day.estimatedMinutes <= session_minutes - 5 + 1e-9, `${session_minutes}/${days}/${phase}/${day.title}: ${day.estimatedMinutes}`);
          const keep = (r: string) => day.slots.filter((x) => x.role === r).length;
          const ref = full.days[day.index];
          assert.ok(ref);
          for (const role of ['main', 'secondary', 'core']) {
            assert.equal(keep(role), ref.slots.filter((x) => x.role === role).length, `${day.title} ${role}`);
          }
          for (const slot of day.slots.filter((x) => ['main', 'secondary', 'core'].includes(x.role))) {
            const original: { sets: number } | undefined = ref.slots.find((x) => x.pattern === slot.pattern && x.role === slot.role);
            assert.equal(slot.sets, original?.sets);
          }
        }
      }
    }
  }
});

test('fixture a is inside every band in the volume phase and warns about nothing; the advanced fixture c misses three bands by a set or less', () => {
  const a = FIXTURES.a as ProfileInput;
  const sa = build(a, 'volume');
  assert.deepEqual(sa.warnings, []);
  const bandsA = bandsFor(a);
  const groupsA = groupVolume(sa.weeklyVolume);
  for (const [g, band] of Object.entries(bandsA)) {
    const v = groupsA[g as keyof typeof groupsA];
    assert.ok(v >= band.min && v <= band.max, `a ${g} ${v} not in ${band.min}-${band.max}`);
  }
  // Isolation exercises in a day with a main lift stop at three sets and nothing goes past four (`setsCap`), so the 1.2x advanced bands
  // are a set short in three groups before the exercises are chosen; `rebalance` closes what it can after that.
  const c = FIXTURES.c as ProfileInput;
  const sc = build(c, 'volume');
  assert.deepEqual(
    sc.warnings.map((w) => w.code),
    ['volume_band', 'volume_band', 'volume_band'],
  );
  for (const w of sc.warnings) assert.ok((w.min ?? 0) - (w.volume ?? 0) > 0 && (w.min ?? 0) - (w.volume ?? 0) <= 1, w.message);
});

test('in the intensity and variation phases no group is more than 2 sets under its band', () => {
  for (const key of ['a', 'c']) {
    const profile = FIXTURES[key] as ProfileInput;
    const bands = bandsFor(profile);
    for (const phase of ['intensity', 'variation'] as const) {
      const groups = groupVolume(build(profile, phase).weeklyVolume);
      for (const [g, band] of Object.entries(bands)) {
        assert.ok(groups[g as keyof typeof groups] >= band.min - 2, `${key} ${phase} ${g}`);
      }
    }
  }
});

test('other fixtures always build and every missed band has a warning', () => {
  for (const key of ['b', 'd', 'e', 'f']) {
    const profile = FIXTURES[key] as ProfileInput;
    for (const phase of PHASES) {
      const s = build(profile, phase);
      const bands = bandsFor(profile);
      const groups = groupVolume(s.weeklyVolume);
      const warned = new Set(s.warnings.filter((w) => w.code === 'volume_band').map((w) => w.group));
      for (const [g, band] of Object.entries(bands)) {
        const v = groups[g as keyof typeof groups];
        if (v < band.min || v > band.max) assert.ok(warned.has(g), `${key} ${phase} ${g} missing warning`);
        else assert.ok(!warned.has(g), `${key} ${phase} ${g} warned while in band`);
      }
    }
  }
});

test('main lifts anchor except in the variation phase; everything else rotates', () => {
  for (const phase of PHASES) {
    for (const day of build(FIXTURES.a as ProfileInput, phase).days) {
      for (const slot of day.slots) {
        const expected = slot.role === 'main' && phase !== 'variation' ? 'anchor' : 'rotate';
        assert.equal(slot.rotation, expected, `${phase} ${slot.role}`);
      }
    }
  }
});

test('rep ranges and rest follow the phase', () => {
  const vol = build(FIXTURES.a as ProfileInput, 'volume').days[0]?.slots[0];
  const int = build(FIXTURES.a as ProfileInput, 'intensity').days[0]?.slots[0];
  assert.deepEqual([vol?.repMin, vol?.repMax, vol?.restSeconds], [6, 8, 150]);
  assert.deepEqual([int?.repMin, int?.repMax, int?.restSeconds], [3, 6, 180]);
});

test('weeks: four entries, week 4 is the deload', () => {
  const w = build(FIXTURES.a as ProfileInput).weeks;
  assert.equal(w.length, 4);
  assert.equal(w[3]?.kind, 'deload');
  assert.equal(w[0]?.kind, 'build');
});

test('missing or empty adjustments change nothing', () => {
  const profile = FIXTURES.a as ProfileInput;
  assert.deepEqual(build(profile), build(profile, 'volume', { adjustments: {} }));
});

test('adjustments: dropBonusDay, earlyDeload, extra sets, removing the lowest accessory', () => {
  const profile = FIXTURES.a as ProfileInput;
  const base = build(profile);
  assert.equal(
    build(profile, 'volume', { adjustments: { dropBonusDay: true } }).days.some((d) => d.kind === 'bonus'),
    false,
  );

  const early = build(profile, 'volume', { adjustments: { earlyDeload: true } }).weeks;
  assert.deepEqual(
    early.map((w) => w.kind),
    ['build', 'build', 'deload', 'deload'],
  );

  const accessorySets = (sk: Skeleton) =>
    sk.days
      .flatMap((d) => d.slots)
      .filter((x) => x.role === 'accessory')
      .reduce((n, x) => n + x.sets, 0);
  for (const session_minutes of [60, 90, 120]) {
    const p = { ...profile, session_minutes };
    const plain = build(p);
    const more = build(p, 'volume', { adjustments: { extraAccessorySets: 2 } });
    assert.equal(accessorySets(more), accessorySets(plain) + 2, `${session_minutes} min`);
    assert.equal(more.applied.extraSets, 2, 'the skeleton reports the sets it added');
    assert.equal(plain.applied.extraSets, 0);
  }

  const fewer = build(profile, 'volume', { adjustments: { removeLowestPriorityAccessory: true } });
  const accessories = (s: Skeleton) => s.days.flatMap((d) => d.slots).filter((x) => x.role === 'accessory').length;
  assert.ok(accessories(fewer) < accessories(base));
});

test('weekly volume uses the real bank muscles', () => {
  const s = build(FIXTURES.a as ProfileInput);
  assert.ok((s.weeklyVolume.Chest ?? 0) >= 10);
});

test('invalid profiles throw instead of building a silent plan', () => {
  const ok = FIXTURES.a as ProfileInput;
  assert.throws(() => build({ ...ok, days_min: Number.NaN, days_max: Number.NaN }), /invalid profile/);
  assert.throws(() => build({ ...ok, days_min: 3.5 }), /invalid profile/);
  assert.throws(() => build({ ...ok, days_min: 4, days_max: 3 }), /invalid profile/);
  assert.throws(() => build({ ...ok, session_minutes: Number.NaN }), /invalid profile/);
});

test('a 30-minute session cannot fit its protected slots: days stay over budget and say so', () => {
  const s = build({ ...(FIXTURES.a as ProfileInput), session_minutes: 30 }, 'intensity');
  const core = s.days.filter((d) => d.kind === 'core');
  assert.ok(core.every((d) => d.estimatedMinutes > 25));
  assert.equal(s.warnings.filter((w) => w.code === 'time_trim').length, core.length);
});

test('the bonus day targets the groups lowest after trimming', () => {
  const profile = { ...(FIXTURES.a as ProfileInput), session_minutes: 45 };
  const s = build(profile, 'intensity');
  const bonus = s.days.find((d) => d.kind === 'bonus');
  assert.ok(bonus);
  const volume = groupVolume(s.weeklyVolume);
  const bands = bandsFor(profile);
  const lowest = Object.keys(volume)
    .filter((g) => g !== 'Abs')
    .sort((a, b) => {
      const mid = (g: string) => (bands[g as keyof typeof bands].min + bands[g as keyof typeof bands].max) / 2 || 1;
      return volume[a as keyof typeof volume] / mid(a) - volume[b as keyof typeof volume] / mid(b);
    })[0];
  assert.ok(lowest);
  const lowestPatterns = Object.entries(patternMuscles(bank))
    .filter(([, m]) => m.primary === lowest || (lowest === 'Back' && ['Lats', 'Upper-Back'].includes(m.primary)))
    .map(([p]) => p);
  assert.ok(
    bonus.slots.some((x) => lowestPatterns.includes(x.pattern)),
    `bonus misses ${lowest}`,
  );
});

test('applied.bonusDayDropped is true only when a bonus day was available and dropped', () => {
  const withBonus = { ...(FIXTURES.a as ProfileInput), days_min: 3, days_max: 4 };
  assert.equal(build(withBonus, 'volume', { adjustments: { dropBonusDay: true } }).applied.bonusDayDropped, true);
  assert.equal(build(withBonus).applied.bonusDayDropped, false);
  const fixed = { ...withBonus, days_max: 3 };
  assert.equal(build(fixed, 'volume', { adjustments: { dropBonusDay: true } }).applied.bonusDayDropped, false, 'no bonus day to lose');
});

test('strength and powerbuilding rests are capped at 45 minutes or less so the protected lifts fit; at 60 they are not', () => {
  const strength = (session_minutes: number, phase: Phase) => build({ experience: 'intermediate', goal: 'strength', days_min: 3, days_max: 3, session_minutes }, phase);
  // This used to run over: with the intensity rests (240 s on the main lift) a 45-minute strength day did not fit its protected slots.
  const short = strength(45, 'intensity');
  assert.equal(short.days[0]?.slots[0]?.restSeconds, 150, 'main lift rest capped');
  assert.ok(
    short.days.every((d) => d.estimatedMinutes <= 40 + 1e-9),
    'every 45-minute day fits its 40 minutes',
  );
  assert.equal(short.warnings.filter((w) => w.code === 'time_trim').length, 0);
  assert.equal(strength(60, 'intensity').days[0]?.slots[0]?.restSeconds, 240, 'an hour keeps the full intensity rest');
  const power = build({ experience: 'intermediate', goal: 'powerbuilding', days_min: 3, days_max: 3, session_minutes: 40 });
  assert.equal(power.days[0]?.slots[0]?.restSeconds, 120);
  const hypertrophy = build({ experience: 'intermediate', goal: 'hypertrophy', days_min: 3, days_max: 3, session_minutes: 40 });
  assert.equal(hypertrophy.days[0]?.slots[0]?.restSeconds, 150, 'other goals keep their rests');
});

test('a returning lifter starts lighter: about 7 in 10 of the sets, the bands scaled with them, and it says what was applied', () => {
  const profile = FIXTURES.c as ProfileInput;
  const normal = build(profile);
  const back = build(profile, 'volume', { adjustments: { returning: true, dropBonusDay: true } });
  const sets = (s: Skeleton) => s.days.flatMap((d) => d.slots.map((x) => x.sets));
  const total = (s: Skeleton) => sets(s).reduce((a, b) => a + b, 0);
  assert.ok(total(back) < total(normal) * 0.8 && total(back) > total(normal) * 0.6, `${total(back)} against ${total(normal)}`);
  assert.equal(back.applied.setsScale, 0.7);
  assert.equal(normal.applied.setsScale, undefined, 'a normal block says nothing');
  for (const day of back.days) for (const slot of day.slots) assert.ok(slot.sets >= (slot.role === 'core' ? 1 : 2), `${day.title} ${slot.pattern}`);
  const bands = bandsFor(profile, 0.7);
  const groups = groupVolume(back.weeklyVolume);
  const misses = Object.entries(bands).filter(([g, band]) => groups[g as keyof typeof groups] < band.min - 1 || groups[g as keyof typeof groups] > band.max + 1);
  assert.deepEqual(misses, [], 'the scaled bands hold');
  assert.ok(bandsFor(profile, 0.7).Chest.max < bandsFor(profile).Chest.max);
});

test("a beginner's or returning lifter's main lifts are stable: the overhead press of a push day becomes the secondary lift", () => {
  const six = { experience: 'beginner' as const, goal: 'hypertrophy' as const, days_min: 6, days_max: 6, session_minutes: 60 };
  const mainPatterns = (s: Skeleton) => s.days.flatMap((d) => d.slots.filter((x) => x.role === 'main').map((x) => x.pattern));
  assert.ok(mainPatterns(build({ ...six, experience: 'intermediate' })).includes('vertical-push'), 'an intermediate keeps the overhead main lift');
  const beginner = build(six);
  assert.ok(!mainPatterns(beginner).includes('vertical-push'));
  const pushB = beginner.days.find((d) => d.title === 'Push B');
  assert.deepEqual(
    pushB?.slots.filter((x) => x.role === 'main' || x.role === 'secondary').map((x) => [x.role, x.pattern]),
    [
      ['main', 'horizontal-push'],
      ['secondary', 'vertical-push'],
    ],
  );
  const returning = build({ ...six, experience: 'intermediate' }, 'volume', { adjustments: { returning: true } });
  assert.ok(!mainPatterns(returning).includes('vertical-push'));
});

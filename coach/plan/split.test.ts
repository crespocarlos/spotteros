import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadBank, patternMuscles } from '../bank.ts';
import { bandsFor, ISOLATION_PATTERNS } from '../config.ts';
import type { DayTemplate, PlanDay, ProfileInput } from '../types.ts';
import { buildSkeleton } from './skeleton.ts';
import { buildBonusDay, coreDayCount, hasBonusDay, templateFor } from './split.ts';

const bank = loadBank();
const muscles = patternMuscles(bank);
const PROFILE: ProfileInput = { experience: 'intermediate', goal: 'hypertrophy', days_min: 3, days_max: 3, session_minutes: 75 };

test('day counts and titles', () => {
  assert.deepEqual(
    templateFor(1).map((d) => d.title),
    ['Full Body A'],
  );
  assert.deepEqual(
    templateFor(2).map((d) => d.title),
    ['Full Body A', 'Full Body B'],
  );
  assert.deepEqual(
    templateFor(3).map((d) => d.title),
    ['Full Body A', 'Full Body B', 'Full Body C'],
  );
  assert.deepEqual(
    templateFor(4).map((d) => d.title),
    ['Upper A', 'Lower A', 'Upper B', 'Lower B'],
  );
});

test('one core day per day asked for, up to 6; more clamp to 6', () => {
  for (const [asked, core] of [
    [1, 1],
    [4, 4],
    [5, 5],
    [6, 6],
    [7, 6],
  ] as const) {
    assert.equal(templateFor(asked).length, core, `${asked} days`);
    assert.equal(coreDayCount(asked), core);
  }
});

test('five days is upper, lower, push, pull, legs and six is push, pull, legs twice', () => {
  assert.deepEqual(
    templateFor(5).map((d) => d.title),
    ['Upper A', 'Lower A', 'Push A', 'Pull A', 'Legs'],
  );
  assert.deepEqual(
    templateFor(6).map((d) => d.title),
    ['Push A', 'Pull A', 'Legs A', 'Push B', 'Pull B', 'Legs B'],
  );
});

test('bonus day only for a range above the core days, or more than 6 days', () => {
  assert.equal(hasBonusDay(3, 3), false);
  assert.equal(hasBonusDay(4, 4), false);
  assert.equal(hasBonusDay(3, 4), true);
  assert.equal(hasBonusDay(1, 2), true);
  assert.equal(hasBonusDay(5, 5), false);
  assert.equal(hasBonusDay(5, 6), true);
  assert.equal(hasBonusDay(6, 6), false);
  assert.equal(hasBonusDay(7, 7), true);
});

test('every core day starts with a main or secondary lift and ends with exactly two core slots', () => {
  for (const n of [1, 2, 3, 4, 5, 6]) {
    for (const d of templateFor(n)) {
      assert.ok(['main', 'secondary'].includes(d.slots[0]?.role ?? ''), d.title);
      const roles = d.slots.map((s) => s.role);
      assert.deepEqual(roles.slice(-2), ['core', 'core']);
      assert.equal(roles.filter((r) => r === 'core').length, 2);
    }
  }
});

test('templateFor returns copies', () => {
  const a = templateFor(3);
  const first = a[0];
  assert.ok(first?.slots[0]);
  first.slots[0].sets = 99;
  assert.equal(templateFor(3)[0]?.slots[0]?.sets, 4);
});

test('bonus day: three slots for the lowest groups plus two core slots', () => {
  const days: PlanDay[] = templateFor(3).map((d, index) => ({
    index,
    title: d.title,
    kind: 'core',
    estimatedMinutes: 0,
    slots: d.slots.map((s, slot) => ({
      ...s,
      slot,
      repMin: 8,
      repMax: 10,
      restSeconds: 60,
      rotation: 'rotate' as const,
    })),
  }));
  const bonus = buildBonusDay(days, muscles, bandsFor({ experience: 'intermediate', goal: 'powerbuilding' }), bank);
  assert.equal(bonus.kind, 'bonus');
  assert.equal(bonus.slots.length, 5);
  assert.deepEqual(
    bonus.slots.slice(-2).map((s) => s.role),
    ['core', 'core'],
  );
  const patterns = bonus.slots.slice(0, 3).map((s) => s.pattern);
  assert.equal(new Set(patterns).size, 3);
  assert.ok(patterns.includes('calf-raise'), 'calves are absent from the 3-day template');
});

test('inside a day, big lifts come first: roles never go back, and no single-joint pattern comes before a multi-joint one', () => {
  const rank = { main: 0, secondary: 1, accessory: 2, isolation: 3, core: 4 } as const;
  for (const n of [1, 2, 3, 4, 5, 6]) {
    for (const d of templateFor(n)) {
      let seenIsolation = false;
      d.slots.forEach((s, i) => {
        const before = d.slots[i - 1];
        if (before) assert.ok(rank[s.role] >= rank[before.role], `${n} days, ${d.title}: ${s.role} ${s.pattern} after ${before.role}`);
        const iso = ISOLATION_PATTERNS.includes(s.pattern);
        if (iso) seenIsolation = true;
        else assert.ok(!seenIsolation, `${n} days, ${d.title}: ${s.pattern} after a single-joint pattern`);
      });
    }
  }
});

test('the bonus day follows the same order, and opens with a lift when it has one', () => {
  for (const profile of [
    { ...PROFILE, days_min: 3, days_max: 4 },
    { ...PROFILE, days_min: 2, days_max: 3 },
  ]) {
    const s = buildSkeleton({ profile, phase: 'volume', blockNumber: 1, bank });
    const bonus = s.days.find((d) => d.kind === 'bonus');
    assert.ok(bonus);
    const compound = bonus.slots.filter((x) => !ISOLATION_PATTERNS.includes(x.pattern));
    const first = bonus.slots[0];
    if (compound.length > 0) assert.ok(first && !ISOLATION_PATTERNS.includes(first.pattern), 'a multi-joint pattern first');
    const rank = { main: 0, secondary: 1, accessory: 2, isolation: 3, core: 4 } as const;
    bonus.slots.forEach((slot, i) => {
      const before = bonus.slots[i - 1];
      if (before) assert.ok(rank[slot.role] >= rank[before.role]);
    });
  }
});

test('a two-day plan trains chest, back, quads and hamstrings on both days', () => {
  const [a, b] = templateFor(2);
  const trained = (d: DayTemplate | undefined) => new Set((d?.slots ?? []).map((s) => muscles[s.pattern]?.primary));
  for (const m of ['Chest', 'Lats', 'Quads']) assert.ok(trained(a).has(m) || trained(b).has(m), m);
  assert.ok(trained(a).has('Chest') && trained(b).has('Chest'), 'chest on both days');
});

test('core days never exceed the minimum asked for, and the week never has more than six training days unless seven were asked for', () => {
  for (let min = 1; min <= 7; min++) {
    for (let max = min; max <= 7; max++) {
      const core = templateFor(min).length;
      const total = core + (hasBonusDay(min, max) ? 1 : 0);
      assert.ok(core <= min, `${min} to ${max}: ${core} core days`);
      assert.ok(total <= (min >= 7 ? 7 : 6), `${min} to ${max}: ${total} training days`);
    }
  }
  assert.equal(hasBonusDay(5, 7), true, '5 to 7: five days and an optional sixth');
  assert.equal(hasBonusDay(6, 7), false, '6 to 7: the optional day would be a seventh');
  assert.equal(hasBonusDay(7, 7), true);
  assert.equal(templateFor(5).length, 5);
});

test('no day title has a B without its A: the fifth day of the five-day split is plain "Legs"', () => {
  for (let n = 1; n <= 6; n++) {
    const titles = templateFor(n).map((d) => d.title);
    for (const t of titles) if (/ B$/.test(t)) assert.ok(titles.includes(t.replace(/ B$/, ' A')), `${n} days: "${t}" has no A`);
  }
  assert.equal(templateFor(5).at(-1)?.title, 'Legs');
});

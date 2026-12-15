import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loggingKind } from '../../lib/logging/kind.ts';
import { SCHEDULE_VERSION } from '../../lib/schedule/version.ts';
import { loadBank } from '../bank.ts';
import { MAX_SWAP_OPTIONS } from '../config.ts';
import { must, PROFILES, runPipeline } from '../fixtures.ts';
import { repRange, restSeconds } from '../plan/phase.ts';
import { roleFor } from '../select/swapOptions.ts';
import type { BankEntry, Plan } from '../types.ts';
import { formatPrescription, loadEquipmentLabels, planToSchedule } from './schedule.ts';

const bank = loadBank();
const labels = loadEquipmentLabels();
const run = runPipeline({ profile: must(PROFILES.a, 'fixture profile a'), blockNumber: 23 });
const plan: Plan = { ...run.result.plan, briefs: Object.fromEntries(run.skeleton.days.map((d) => [d.index, `Brief for ${d.title}`])), note: 'A block note.' };
const earlySkeleton = { ...run.skeleton, weeks: run.skeleton.weeks.map((w) => (w.week === 3 ? { ...w, kind: 'deload' as const } : w)) };
const convert = (p: Plan = plan, fromDate = '2026-12-01', b: readonly BankEntry[] = bank) =>
  planToSchedule({ skeleton: run.skeleton, plan: p, bank: b, equipmentLabels: labels, fromDate, language: 'en' });

test('the schedule has the shape the app reads', () => {
  const s = convert();
  assert.equal(s.schema_version, SCHEDULE_VERSION);
  assert.equal(s.title, 'Workout 23');
  assert.equal(s.from_date, '2026-12-01');
  assert.equal(s.to_date, '2026-12-28');
  assert.equal(s.coach_note, 'A block note.');
  assert.equal(s.days.length, run.skeleton.days.length);
  s.days.forEach((d, i) => {
    assert.equal(d.title, run.skeleton.days[i]?.title);
    assert.equal(d.coach_brief, `Brief for ${d.title}`);
    assert.equal(d.exercises.length, run.skeleton.days[i]?.slots.length);
    for (const e of d.exercises) {
      assert.match(e.prescription, /^\d+ \/ \d+( to \d+)?( seconds)?$/);
      assert.match(e.rest, /^\d+s$/);
      assert.ok(e.name);
      assert.deepEqual(
        Object.keys(e).filter(
          (k) =>
            ![
              'name',
              'prescription',
              'rest',
              'machine',
              'cues',
              'youtube_url',
              'id',
              'sets',
              'rep_min',
              'rep_max',
              'rest_s',
              'muscle_groups',
              'secondary_muscles',
              'logging',
              'day_index',
              'slot_index',
              'swapOptions',
            ].includes(k),
        ),
        [],
      );
      assert.equal(e.day_index, run.skeleton.days[i]?.index);
      assert.deepEqual(e.swapOptions, [], 'no swap context: no alternative is stored');
    }
    assert.deepEqual(
      d.exercises.map((e) => e.slot_index),
      run.skeleton.days[i]?.slots.map((s) => s.slot),
    );
    assert.equal(new Set(d.exercises.map((e) => e.name)).size, d.exercises.length);
  });
});

test('every exercise carries the bank id, numeric sets, reps, rest and muscles, and every day its estimate', () => {
  const s = convert();
  s.days.forEach((d, i) => {
    const day = must(run.skeleton.days[i], `skeleton day ${i}`);
    assert.equal(d.estimated_minutes, day.estimatedMinutes);
    assert.ok(d.estimated_minutes > 0);
    d.exercises.forEach((e, j) => {
      const slot = must(day.slots[j], `slot ${j} of day ${i}`);
      const entry = must(
        bank.find((b) => b.id === e.id),
        `bank entry ${e.id}`,
      );
      assert.equal(entry.name, e.name);
      assert.deepEqual([e.sets, e.rep_min, e.rep_max, e.rest_s], [slot.sets, slot.repMin, slot.repMax, slot.restSeconds]);
      assert.deepEqual(e.muscle_groups, entry.primary);
      assert.deepEqual(e.secondary_muscles, entry.secondary);
      assert.equal(e.prescription, formatPrescription(e.sets, e.rep_min, e.rep_max));
      assert.equal(e.rest, `${e.rest_s}s`);
    });
  });
});

test('adaptation reasons are stored only when something changed, and block_id is left to the save', () => {
  assert.deepEqual(convert().adaptations, [{ code: 'deload_week', text: 'Week 4 lists fewer sets; use a little less weight.' }], 'a plain block says only what its last week asks');
  assert.ok(!('block_id' in convert()));
  const s = planToSchedule({
    skeleton: earlySkeleton,
    plan,
    bank,
    equipmentLabels: labels,
    fromDate: '2026-12-01',
    adjustments: { dropCandidates: [], forceRotate: [], earlyDeload: true },
    language: 'en',
  });
  assert.deepEqual(
    s.adaptations?.map((a) => a.code),
    ['early_deload', 'deload_week'],
  );
  assert.match(s.adaptations?.[0]?.text ?? '', /lighter week 3 as well as week 4/);
  const none = planToSchedule({ skeleton: run.skeleton, plan, bank, equipmentLabels: labels, fromDate: '2026-12-01', adjustments: { dropCandidates: [], forceRotate: [] }, language: 'en' });
  assert.deepEqual(
    none.adaptations?.map((a) => a.code),
    ['deload_week'],
    'nothing adapted: only the week plan line',
  );
  assert.equal(none.adaptations?.[0]?.text, 'Week 4 lists fewer sets; use a little less weight.');
  assert.equal(s.adaptations?.[1]?.text, 'Weeks 3 and 4 list fewer sets; use a little less weight.');
});

test('the first exercise carries the slot prescription, the equipment labels and the bank cues', () => {
  const s = convert();
  const slot = must(must(run.skeleton.days[0], 'skeleton day 0').slots[0], 'slot 0 of day 0');
  const id = plan.slots.find((p) => p.day === 0 && p.slot === slot.slot)?.exerciseId;
  const entry = must(
    bank.find((e) => e.id === id),
    `bank entry ${id}`,
  );
  const e = must(must(s.days[0], 'schedule day 0').exercises[0], 'exercise 0 of day 0');
  assert.equal(e.name, entry.name);
  assert.equal(e.prescription, `${slot.sets} / ${slot.repMin} to ${slot.repMax}`);
  assert.equal(e.rest, `${slot.restSeconds}s`);
  assert.equal(e.machine, entry.equipment.map((k) => labels[k]).join(' + ') || undefined);
  assert.equal(e.cues, entry.cues);
});

test('youtube_url only for a checked video id, and machine is left out for bodyweight', () => {
  const withVideo = bank.map((e) => ({ ...e, video_id: 'abc123' }));
  assert.ok(convert(plan, '2026-12-01', withVideo).days.every((d) => d.exercises.every((e) => e.youtube_url === 'https://www.youtube.com/watch?v=abc123')));
  assert.ok(convert().days.every((d) => d.exercises.every((e) => !('youtube_url' in e) || e.youtube_url)));
  const none = bank.map((e) => ({ ...e, video_id: null, equipment: [] }));
  assert.ok(convert(plan, '2026-12-01', none).days.every((d) => d.exercises.every((e) => !('machine' in e) && !('youtube_url' in e))));
});

test('a missing brief or note is left out, not written empty', () => {
  const s = convert({ ...plan, briefs: { 0: 'Only the first' }, note: undefined });
  assert.equal(s.days[0]?.coach_brief, 'Only the first');
  assert.ok(s.days.slice(1).every((d) => !('coach_brief' in d)));
  assert.ok(!('coach_note' in s));
});

test('two exercises with one name in a day throw', () => {
  const day = must(run.skeleton.days[0], 'skeleton day 0');
  const first = must(
    plan.slots.find((p) => p.day === 0 && p.slot === must(day.slots[0], 'slot 0').slot),
    'the planned first slot',
  );
  const second = must(day.slots[1], 'slot 1').slot;
  const slots = plan.slots.map((p) => (p.day === 0 && p.slot === second ? { ...p, exerciseId: first.exerciseId } : p));
  assert.throws(() => convert({ ...plan, slots }), { message: `day 0 slot ${second} repeats an exercise of the same day` });
});

test('a slot without an exercise, or an unknown exercise, throws', () => {
  assert.throws(() => convert({ ...plan, slots: plan.slots.slice(1) }), /no exercise in the plan/);
  assert.throws(() => convert({ ...plan, slots: plan.slots.map((p, i) => (i === 0 ? { ...p, exerciseId: 'nope' } : p)) }), /not in the bank/);
});

test('the prescription is one number when the range is one number', () => {
  assert.equal(formatPrescription(4, 8, 8), '4 / 8');
  assert.equal(formatPrescription(4, 6, 8), '4 / 6 to 8');
});

test('to_date is 27 days after from_date, across month ends and a leap day', () => {
  assert.equal(convert(plan, '2026-12-15').to_date, '2027-01-11');
});

test('deload_weeks lists the lighter weeks of the block, week 3 included after an early deload', () => {
  assert.deepEqual(convert().deload_weeks, [4]);
  const s = planToSchedule({ skeleton: earlySkeleton, plan, bank, equipmentLabels: labels, fromDate: '2026-12-01', language: 'en' });
  assert.deepEqual(s.deload_weeks, [3, 4]);
});

test('every exercise carries how its sets are logged, derived from the bank', () => {
  const s = convert();
  for (const d of s.days) {
    for (const e of d.exercises) {
      const entry = must(
        bank.find((b) => b.id === e.id),
        `bank entry ${e.id}`,
      );
      assert.equal(e.logging, loggingKind({ equipment: entry.equipment, id: entry.id }), e.name);
      assert.ok(['weight_reps', 'reps', 'time'].includes(e.logging));
    }
  }
});

test('a hold is prescribed in seconds, with the seconds as its range; a rep exercise keeps the role range', () => {
  const holdId = 'plank';
  const slot = run.skeleton.days.flatMap((d) => d.slots.map((s) => ({ day: d.index, s }))).find(({ s }) => s.role === 'core');
  assert.ok(slot);
  const swapped: Plan = { ...plan, slots: plan.slots.map((p) => (p.day === slot.day && p.slot === slot.s.slot ? { ...p, exerciseId: holdId } : p)) };
  const e = convert(swapped).days[slot.day]?.exercises[slot.s.slot];
  assert.ok(e);
  assert.equal(e.logging, 'time');
  assert.match(e.prescription, /^\d+ \/ \d+ to \d+ seconds$/);
  assert.ok(e.rep_min >= 15 && e.rep_max <= 90, 'seconds, not the 10 to 15 reps of a core slot');
  const rep = convert(plan)
    .days.flatMap((d) => d.exercises)
    .find((x) => x.logging === 'weight_reps');
  assert.ok(rep && !/seconds/.test(rep.prescription));
});

test('the block says what each week asks: build weeks at full sets and load, the deload lighter', () => {
  const s = convert();
  assert.deepEqual(
    s.week_plan?.map((w) => [w.week, w.kind]),
    [
      [1, 'build'],
      [2, 'build'],
      [3, 'build'],
      [4, 'deload'],
    ],
  );
  assert.deepEqual(s.week_plan?.[0], { week: 1, kind: 'build', sets_multiplier: 1, load_multiplier: 1 });
  assert.deepEqual(s.week_plan?.[3], { week: 4, kind: 'deload', sets_multiplier: 0.6, load_multiplier: 0.9 });
});

test('with a swap context every exercise stores up to four alternatives of its slot: the same slot indexes and set count, sized by their own role, with why, never an exercise of that day', () => {
  const profile = must(PROFILES.a, 'fixture profile a');
  const s = planToSchedule({
    skeleton: run.skeleton,
    plan,
    bank,
    equipmentLabels: labels,
    fromDate: '2026-12-01',
    swap: { profile, history: [], dropCandidates: new Set(['flat-dumbbell-bench-press']), stableMains: false },
    language: 'en',
  });
  let stored = 0;
  for (const d of s.days) {
    const onDay = new Set(d.exercises.map((e) => e.id));
    for (const e of d.exercises) {
      assert.ok(e.swapOptions.length <= MAX_SWAP_OPTIONS);
      stored += e.swapOptions.length;
      for (const o of e.swapOptions) {
        assert.equal(o.day_index, e.day_index);
        assert.equal(o.slot_index, e.slot_index);
        assert.equal(o.sets, e.sets);
        assert.ok(o.match === 'movement' || o.match === 'muscle');
        const entry = must(
          bank.find((b) => b.id === o.id),
          o.id,
        );
        const slotRole = must(run.skeleton.days[e.day_index]?.slots[e.slot_index], 'slot').role;
        const role = entry.roles.includes(slotRole) ? slotRole : roleFor(entry, slotRole);
        assert.equal(o.rest_s, restSeconds(role, run.skeleton.phase, profile.goal, profile.session_minutes), `${o.id} rests as a ${role}`);
        if (o.logging !== 'time') assert.deepEqual([o.rep_min, o.rep_max], repRange(role, run.skeleton.phase, profile.goal), `${o.id} is sized as a ${role}`);
        assert.ok(!onDay.has(o.id), `${o.id} is already on ${d.title}`);
        assert.notEqual(o.id, 'flat-dumbbell-bench-press');
        assert.ok(!('swapOptions' in o), 'an option has no options of its own');
        assert.match(o.prescription, /^\d+ \/ \d+( to \d+)?( seconds)?$/);
      }
    }
  }
  assert.ok(stored > 0, 'a full gym leaves room for alternatives');
});

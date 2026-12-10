import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Schedule } from '../run/schedule.ts';
import type { BankEntry, Profile, Role, Skeleton } from '../types.ts';
import { loadCases } from './cases.ts';
import { generateCase } from './generate.ts';
import type { EvalInput } from './validators.ts';
import { VALIDATORS, validate } from './validators.ts';

const check = (id: string, input: EvalInput) => {
  const v = VALIDATORS.find((x) => x.id === id);
  assert.ok(v, `no validator ${id}`);
  return v.check(input);
};

// ---------------------------------------------------------------------------------------------
// A tiny hand-made bank, skeleton and schedule, so each validator can be shown to fail for the
// one reason it exists and to pass without it.
// ---------------------------------------------------------------------------------------------

const entry = (id: string, pattern: string, primary: string[], secondary: string[], equipment: string[], contra: string[] = []): BankEntry => ({
  id,
  name: id.replace(/-/g, ' '),
  aliases: [],
  pattern,
  primary,
  secondary,
  equipment,
  roles: ['main'],
  fatigue: 2,
  unilateral: false,
  variation: [],
  contra,
  cues: '',
  video_id: null,
});

const BANK: BankEntry[] = [
  entry('back-squat', 'squat', ['Quads'], ['Glutes'], ['barbell', 'squat_rack'], ['lumbar-load']),
  entry('bench-press', 'horizontal-push', ['Chest'], ['Triceps', 'Front-Delts'], ['barbell', 'adjustable_bench'], ['shoulder-extension-loaded']),
  entry('row', 'horizontal-pull', ['Lats'], ['Biceps'], ['dumbbells']),
  entry('curl', 'elbow-flexion', ['Biceps'], [], ['dumbbells']),
  entry('lateral-raise', 'lateral-delt', ['Side-Delts'], [], ['dumbbells']),
  entry('leg-curl', 'knee-flexion', ['Hamstrings'], [], ['leg_curl']),
  entry('plank', 'core-anti-extension', ['Abs'], [], ['floor_mat']),
  entry('crunch', 'core-flexion', ['Abs'], [], ['floor_mat']),
  entry('ab-wheel', 'core-anti-extension', ['Abs'], [], ['ab_wheel']),
  entry('parallel-bar-dip', 'horizontal-push', ['Chest'], ['Triceps'], ['pullup_dip_station']),
  entry('overhead-press', 'vertical-push', ['Front-Delts'], ['Triceps'], ['barbell'], ['overhead']),
];

interface Item {
  id: string;
  role: Role;
  sets?: number;
  reps?: [number, number];
  rest?: number;
  logging?: 'weight_reps' | 'reps' | 'time';
  prescription?: string;
}

const PROFILE: Profile = {
  experience: 'intermediate',
  goal: 'hypertrophy',
  days_min: 2,
  days_max: 2,
  session_minutes: 60,
  equipment: ['barbell', 'squat_rack', 'adjustable_bench', 'dumbbells', 'floor_mat', 'leg_curl'],
  avoid_equipment: [],
  injuries: [],
};

const DEFAULT_DAY: Item[] = [
  { id: 'back-squat', role: 'main', sets: 4, reps: [6, 10], rest: 150 },
  { id: 'row', role: 'secondary', sets: 3, reps: [8, 12], rest: 105 },
  { id: 'curl', role: 'isolation', sets: 3, reps: [12, 20], rest: 50 },
  { id: 'crunch', role: 'core', sets: 2, reps: [10, 15], rest: 40, logging: 'reps' },
];

function build({ profile = PROFILE, days = [DEFAULT_DAY, DEFAULT_DAY], edit }: { profile?: Profile; days?: Item[][]; edit?: (s: Schedule) => void } = {}): EvalInput {
  const byId = new Map(BANK.map((e) => [e.id, e]));
  const skeleton: Skeleton = {
    phase: 'volume',
    blockNumber: 1,
    weeks: [1, 2, 3, 4].map((week) => ({ week, kind: week === 4 ? ('deload' as const) : ('build' as const), setsMultiplier: week === 4 ? 0.6 : 1, loadMultiplier: week === 4 ? 0.9 : 1 })),
    weeklyVolume: {},
    warnings: [],
    applied: { bonusDayDropped: false, extraSets: 0 },
    days: days.map((items, index) => ({
      index,
      title: `Day ${index + 1}`,
      kind: 'core' as const,
      estimatedMinutes: 0,
      slots: items.map((it, slot) => ({ slot, role: it.role, pattern: byId.get(it.id)?.pattern ?? 'squat', sets: it.sets ?? 3, repMin: 8, repMax: 10, restSeconds: 60, rotation: 'rotate' as const })),
    })),
  };
  const schedule: Schedule = {
    title: 'Workout 1',
    from_date: '2026-01-05',
    to_date: '2026-02-01',
    deload_weeks: [4],
    adaptations: [{ code: 'deload_week', text: 'Week 4: do about 3 of every 5 sets, a little lighter.' }],
    week_plan: skeleton.weeks.map((w) => ({ week: w.week, kind: w.kind, sets_multiplier: w.setsMultiplier, load_multiplier: w.loadMultiplier })),
    days: days.map((items, d) => ({
      title: `Day ${d + 1}`,
      estimated_minutes: 40,
      exercises: items.map((it, slot) => {
        const e = byId.get(it.id) as BankEntry;
        const [lo, hi] = it.reps ?? [8, 10];
        return {
          day_index: d,
          slot_index: slot,
          swapOptions: [],
          name: e.name,
          prescription: it.prescription ?? `${it.sets ?? 3} / ${lo} to ${hi}`,
          rest: `${it.rest ?? 60}s`,
          id: e.id,
          sets: it.sets ?? 3,
          rep_min: lo,
          rep_max: hi,
          rest_s: it.rest ?? 60,
          muscle_groups: e.primary,
          secondary_muscles: e.secondary,
          logging: it.logging ?? 'weight_reps',
        };
      }),
    })),
  };
  edit?.(schedule);
  return { profile, skeleton, plan: { blockNumber: 1, slots: [] }, schedule, bank: BANK, history: [], candidates: {} };
}

const fails = (id: string, input: EvalInput) => check(id, input).failures.join(' | ');

test('every validator has an id, a title and a check, and the ids are unique', () => {
  assert.equal(new Set(VALIDATORS.map((v) => v.id)).size, VALIDATORS.length);
  for (const v of VALIDATORS) assert.ok(v.id && v.title && typeof v.check === 'function');
});

test('equipment: an exercise the person does not own, or avoids, fails', () => {
  assert.equal(check('equipment', build()).pass, true);
  const missing = build({ profile: { ...PROFILE, equipment: ['dumbbells', 'floor_mat'] } });
  assert.match(fails('equipment', missing), /back-squat needs barbell, squat_rack/);
  const avoided = build({ profile: { ...PROFILE, avoid_equipment: ['dumbbells'] } });
  assert.match(fails('equipment', avoided), /row needs dumbbells/);
});

test('injury: a tag the injury blocks fails; it does not apply without an injury', () => {
  assert.equal(check('injury', build()).applicable, false);
  assert.equal(check('injury', build({ profile: { ...PROFILE, injuries: ['shoulder'] } })).pass, true, 'a shoulder injury does not block a squat');
  assert.match(fails('injury', build({ profile: { ...PROFILE, injuries: ['lower-back'] } })), /back-squat is tagged lumbar-load/);
  assert.equal(check('injury', build({ profile: { ...PROFILE, injuries: ['other'] } })).pass, true, 'other blocks nothing by tag');
});

/** Give the first exercise of day 1 these swap options (copies of the day's exercises, renamed to the given ids). */
const withOptions =
  (...ids: string[]) =>
  (s: Schedule) => {
    const first = s.days[0]?.exercises[0];
    if (!first) return;
    first.swapOptions = ids.map((id) => {
      const e = BANK.find((b) => b.id === id) as BankEntry;
      const { swapOptions: _, ...rest } = first;
      return { ...rest, id, name: e.name, match: 'movement' as const };
    });
  };

test('exclusions: an excluded exercise in the block fails; it does not apply with no exclusion and no swap option', () => {
  assert.equal(check('exclusions', build()).applicable, false);
  assert.equal(check('exclusions', { ...build(), excluded: ['plank'] }).pass, true, 'an exclusion the block does not use');
  assert.match(fails('exclusions', { ...build(), excluded: ['row'] }), /Day 1 #2 row is excluded/);
});

test('exclusions: a swap option that is excluded, not owned, avoided or blocked by an injury fails', () => {
  assert.equal(check('exclusions', build({ edit: withOptions('lateral-raise', 'leg-curl') })).pass, true);
  assert.match(fails('exclusions', { ...build({ edit: withOptions('lateral-raise') }), excluded: ['lateral-raise'] }), /swap option lateral-raise of back-squat is excluded/);
  assert.match(fails('exclusions', build({ edit: withOptions('ab-wheel') })), /swap option ab-wheel of back-squat needs ab_wheel/);
  assert.match(fails('exclusions', build({ profile: { ...PROFILE, avoid_equipment: ['leg_curl'] }, edit: withOptions('leg-curl') })), /swap option leg-curl of back-squat needs leg_curl/);
  assert.match(
    fails('exclusions', build({ profile: { ...PROFILE, equipment: [...PROFILE.equipment, 'barbell'], injuries: ['shoulder'] }, edit: withOptions('overhead-press') })),
    /swap option overhead-press of back-squat is tagged overhead/,
  );
});

test('time_budget: the day plus the warm-up must fit the session length plus 10 percent', () => {
  assert.equal(check('time_budget', build()).pass, true);
  const long = build({
    edit: (s) => {
      if (s.days[0]) s.days[0].estimated_minutes = 62;
    },
  });
  assert.match(fails('time_budget', long), /Day 1: 67 min/);
  const edge = build({
    edit: (s) => {
      if (s.days[0]) s.days[0].estimated_minutes = 61;
    },
  });
  assert.equal(check('time_budget', edge).pass, true, '61 + 5 = 66 = 60 x 1.1');
});

test('time_budget: it recomputes from sets and rest, so a stated estimate that is too low does not hide a long day', () => {
  const lie = build({ days: [[{ id: 'back-squat', role: 'main', sets: 5, rest: 300 }, ...DEFAULT_DAY.slice(1), { id: 'ab-wheel', role: 'core', sets: 5, rest: 300 }], DEFAULT_DAY] });
  assert.match(fails('time_budget', lie), /Day 1/);
});

test('rep_rest: reps and rest must sit in the goal window of the slot role', () => {
  assert.equal(check('rep_rest', build()).pass, true);
  assert.match(
    fails('rep_rest', build({ days: [[{ id: 'back-squat', role: 'main', reps: [3, 5], rest: 150 }, ...DEFAULT_DAY.slice(1)], DEFAULT_DAY] })),
    /main\): 3 to 5 reps, hypertrophy allows 5 to 12/,
  );
  assert.match(fails('rep_rest', build({ days: [[{ id: 'back-squat', role: 'main', reps: [6, 10], rest: 30 }, ...DEFAULT_DAY.slice(1)], DEFAULT_DAY] })), /rest 30s/);
  const strength = build({ profile: { ...PROFILE, goal: 'strength' } });
  assert.match(fails('rep_rest', strength), /strength allows 2 to 6/, 'hypertrophy reps are too many for a strength goal');
  assert.match(
    fails('rep_rest', build({ profile: { ...PROFILE, goal: 'fat_loss' }, days: [[{ id: 'back-squat', role: 'main', reps: [8, 12], rest: 240 }, ...DEFAULT_DAY.slice(1)], DEFAULT_DAY] })),
    /rest 240s, fat_loss allows 60 to 150s/,
  );
});

test('rep_rest: a hold is judged in seconds, and 10 to 15 of them is too short', () => {
  const hold = (reps: [number, number]) =>
    build({ days: [[...DEFAULT_DAY.slice(0, 3), { id: 'plank', role: 'core', sets: 2, reps, rest: 40, logging: 'time', prescription: `2 / ${reps[0]} to ${reps[1]} seconds` }], DEFAULT_DAY] });
  assert.equal(check('rep_rest', hold([20, 40])).pass, true);
  assert.match(fails('rep_rest', hold([10, 15])), /plank \(core\): 10 to 15 s/);
});

test('order: roles never go back, a day does not open with isolation, no compound after an isolation', () => {
  assert.equal(check('order', build()).pass, true);
  const roles = build({ days: [[DEFAULT_DAY[0] as Item, DEFAULT_DAY[2] as Item, DEFAULT_DAY[1] as Item, DEFAULT_DAY[3] as Item], DEFAULT_DAY] });
  assert.match(fails('order', roles), /secondary row comes after isolation curl/);
  const opens = build({ days: [[{ id: 'curl', role: 'isolation' }, { id: 'back-squat', role: 'main' }, DEFAULT_DAY[3] as Item], DEFAULT_DAY] });
  assert.match(fails('order', opens), /opens with an isolation exercise \(curl\)/);
  const late = build({ days: [[{ id: 'back-squat', role: 'main' }, { id: 'curl', role: 'accessory' }, { id: 'row', role: 'accessory' }, DEFAULT_DAY[3] as Item], DEFAULT_DAY] });
  assert.match(fails('order', late), /row \(compound\) comes after curl \(isolation\)/);
});

test('no_duplicates: the same exercise twice in a day, or three times in a week, fails', () => {
  assert.equal(check('no_duplicates', build()).pass, true);
  assert.match(fails('no_duplicates', build({ days: [[...DEFAULT_DAY, { id: 'curl', role: 'core' }], DEFAULT_DAY] })), /Day 1: curl twice/);
  assert.match(fails('no_duplicates', build({ days: [DEFAULT_DAY, DEFAULT_DAY, DEFAULT_DAY] })), /back-squat appears 3 times in the week/);
});

test('volume: weekly hard sets per group count the first primary muscle as 1 and every other muscle as 0.5', () => {
  // Two identical days: squat 4 sets, row 3, curl 3, crunch 2.
  const v = fails('volume', build());
  assert.match(v, /Quads: 8 sets/, '4 sets twice');
  assert.match(v, /Glutes: 4 sets/, 'a secondary muscle: half a set per set');
  assert.match(v, /Back: 6 sets/, '3 sets of rows twice');
  assert.match(v, /Chest: 0 sets, band 10 to 16/);
  assert.doesNotMatch(v, /Biceps/, '3 sets of rows at half plus 3 of curls, twice: 9, inside 8 to 14');
});

test('volume: a block whose every group is in its band passes, and the same block with one set an exercise does not', () => {
  const c = loadCases().find((x) => x.name === 'advanced-hypertrophy-6d-gym-90min');
  assert.ok(c);
  const g = generateCase(c);
  const input: EvalInput = { profile: c.profile, skeleton: g.skeleton, plan: g.plan, schedule: g.schedule, bank: g.bank, history: g.history, candidates: g.candidates };
  assert.equal(check('volume', input).pass, true);
  const thin = structuredClone(g.schedule);
  for (const d of thin.days) for (const e of d.exercises) e.sets = 1;
  assert.equal(check('volume', { ...input, schedule: thin }).pass, false);
});

test('frequency: a major muscle trained on one day only fails; one core day does not apply', () => {
  assert.equal(check('frequency', build({ days: [DEFAULT_DAY] })).applicable, false);
  const once = build({
    days: [
      [
        { id: 'back-squat', role: 'main', sets: 4 },
        { id: 'bench-press', role: 'secondary', sets: 3 },
      ],
      [{ id: 'back-squat', role: 'main', sets: 4 }],
    ],
  });
  assert.match(fails('frequency', once), /Chest is trained on 1 day/);
  assert.match(fails('frequency', once), /Back is trained on 0 days/);
});

test('push_pull: far more pushing than pulling fails', () => {
  const pushy = build({ days: [[{ id: 'bench-press', role: 'main', sets: 4 }], [{ id: 'bench-press', role: 'main', sets: 4 }]] });
  assert.match(fails('push_pull', pushy), /ratio 0\.00/);
  const even = build({
    days: [
      [
        { id: 'bench-press', role: 'main', sets: 4 },
        { id: 'row', role: 'secondary', sets: 5 },
      ],
    ],
  });
  assert.equal(check('push_pull', even).pass, true);
  assert.equal(check('push_pull', build({ days: [[{ id: 'row', role: 'main', sets: 4 }]] })).applicable, false, 'no pushing at all: nothing to compare');
});

test('days: a plan needs a core day for each day asked for, up to six', () => {
  assert.equal(check('days', build()).pass, true);
  const three = build({ profile: { ...PROFILE, days_min: 3, days_max: 3 } });
  assert.match(fails('days', three), /2 core days for 3 days a week/);
  const six = build({ profile: { ...PROFILE, days_min: 6, days_max: 6 }, days: [DEFAULT_DAY, DEFAULT_DAY, DEFAULT_DAY, DEFAULT_DAY] });
  assert.match(fails('days', six), /4 core days for 6 days a week/);
});

test('days: core days never exceed the minimum asked for, and the week never has more than six training days', () => {
  const extra = (days: Item[][]) => build({ profile: { ...PROFILE, days_min: 2, days_max: 2 }, days });
  assert.match(fails('days', extra([DEFAULT_DAY, DEFAULT_DAY, DEFAULT_DAY])), /3 core days is more than the 2 asked for/);
  const seven = build({ profile: { ...PROFILE, days_min: 6, days_max: 7 }, days: Array.from({ length: 7 }, () => DEFAULT_DAY) });
  assert.match(fails('days', seven), /more than six/);
});

test('deload: the last week must be marked and must cut sets and load in the week plan', () => {
  assert.equal(check('deload', build()).pass, true);
  assert.match(
    fails(
      'deload',
      build({
        edit: (s) => {
          delete s.deload_weeks;
        },
      }),
    ),
    /week 4 is not marked as a deload/,
  );
  assert.match(
    fails(
      'deload',
      build({
        edit: (s) => {
          delete s.week_plan;
        },
      }),
    ),
    /no week_plan/,
  );
  assert.match(
    fails(
      'deload',
      build({
        edit: (s) => {
          if (s.week_plan?.[3]) s.week_plan[3].sets_multiplier = 1;
        },
      }),
    ),
    /does not cut sets and load/,
  );
});

test('deload: the week must also be said in words (an adaptations line), not only in the week plan', () => {
  assert.match(
    fails(
      'deload',
      build({
        edit: (s) => {
          delete s.adaptations;
        },
      }),
    ),
    /no line that says what week 4 asks/,
  );
});

test('stable_mains: applies to a beginner or a returning block, and a dip, a pull-up or an overhead press as main fails', () => {
  assert.equal(check('stable_mains', build()).applicable, false, 'an intermediate with no break');
  const beginner = { ...PROFILE, experience: 'beginner' as const };
  assert.equal(check('stable_mains', build({ profile: beginner })).pass, true, 'a squat is stable');
  const bad = build({ profile: beginner, days: [[{ id: 'parallel-bar-dip', role: 'main', sets: 4, reps: [6, 10], rest: 150 }, ...DEFAULT_DAY.slice(1)], DEFAULT_DAY] });
  assert.match(fails('stable_mains', bad), /parallel-bar-dip \(horizontal-push\) is not a stable main lift for a beginner/);
  const returning = build({
    days: [[{ id: 'overhead-press', role: 'main', sets: 4, reps: [6, 10], rest: 150 }, ...DEFAULT_DAY.slice(1)], DEFAULT_DAY],
    edit: (s) => {
      s.adaptations = [...(s.adaptations ?? []), { code: 'returning_lighter', text: 'x' }];
    },
  });
  assert.equal(check('stable_mains', returning).applicable, true, 'a returning block is held to it too');
  assert.match(fails('stable_mains', returning), /overhead-press \(vertical-push\) is not a stable main lift for someone returning/);
});

test('every validator says whether it is independent of the planner or a consistency check of shared logic, and the headline counts only the first', () => {
  const kinds = Object.fromEntries(VALIDATORS.map((v) => [v.id, v.independence]));
  for (const id of ['schedule_shape', 'equipment', 'injury', 'time_budget', 'rep_rest', 'order', 'no_duplicates', 'days', 'deload', 'stable_mains']) assert.equal(kinds[id], 'independent', id);
  for (const id of ['volume', 'frequency', 'push_pull', 'logging', 'novelty', 'preferences']) assert.equal(kinds[id], 'shared', id);
});

test('logging: bodyweight is logged as reps, a hold as seconds, loaded work with a weight', () => {
  assert.equal(check('logging', build()).pass, true);
  assert.match(
    fails('logging', build({ days: [[...DEFAULT_DAY.slice(0, 3), { id: 'crunch', role: 'core', logging: 'weight_reps' }], DEFAULT_DAY] })),
    /crunch is logged as weight_reps, expected reps/,
  );
  assert.match(fails('logging', build({ days: [[...DEFAULT_DAY.slice(0, 3), { id: 'plank', role: 'core', logging: 'reps' }], DEFAULT_DAY] })), /plank is logged as reps, expected time/);
  assert.match(fails('logging', build({ days: [[...DEFAULT_DAY.slice(0, 3), { id: 'plank', role: 'core', logging: 'time', prescription: '2 / 10 to 15' }], DEFAULT_DAY] })), /not in seconds/);
  assert.match(
    fails('logging', build({ days: [[...DEFAULT_DAY.slice(0, 3), { id: 'crunch', role: 'core', logging: 'reps', prescription: '2 / 30 seconds' }], DEFAULT_DAY] })),
    /counted in reps but its prescription says seconds/,
  );
  assert.match(fails('logging', build({ days: [[{ id: 'back-squat', role: 'main', logging: 'reps' }, ...DEFAULT_DAY.slice(1)], DEFAULT_DAY] })), /back-squat is logged as reps, expected weight_reps/);
});

test('schedule_shape: the app parser must accept the block as it is, with nothing to repair', () => {
  assert.equal(check('schedule_shape', build()).pass, true);
  assert.equal(check('schedule_shape', build({ edit: (s) => ((s as unknown as { days: unknown }).days = 'nope') })).pass, false);
  assert.match(
    fails(
      'schedule_shape',
      build({
        edit: (s) => {
          (s.days[0]?.exercises[0] as unknown as { sets: string }).sets = 'four';
        },
      }),
    ),
    /repair/,
  );
});

test('preferences: needs ratings; a disliked pick fails only while a liked or neutral candidate of the slot fits', () => {
  assert.equal(check('preferences', build()).applicable, false);
  const candidate = (id: string) => ({ id, name: id, novel: true, anchor: false });
  const input = (exerciseId: string, list: string[]): EvalInput => ({
    ...build(),
    plan: { blockNumber: 1, slots: [{ day: 0, slot: 1, exerciseId }] },
    candidates: { '0:1': list.map(candidate) },
    preferences: new Map([['row', -1]]),
  });
  assert.match(fails('preferences', input('row', ['row', 'curl'])), /row \(day 0, slot 1\) is disliked while another candidate fits/);
  assert.equal(check('preferences', input('row', ['row'])).pass, true, 'nothing else fits');
  assert.equal(check('preferences', input('curl', ['row', 'curl'])).pass, true);
});

test('novelty: needs a history; with one, rotating slots must change', () => {
  assert.equal(check('novelty', build()).applicable, false);
});

// ---------------------------------------------------------------------------------------------
// The real planner against the real bank
// ---------------------------------------------------------------------------------------------

test('validate runs every validator and returns a verdict for each', () => {
  const c = loadCases()[0];
  assert.ok(c);
  const g = generateCase(c);
  const out = validate({ profile: g.case.profile, skeleton: g.skeleton, plan: g.plan, schedule: g.schedule, bank: g.bank, history: g.history, candidates: g.candidates });
  assert.deepEqual(
    Object.keys(out),
    VALIDATORS.map((v) => v.id),
  );
});

test('the exclusion profiles pass the exclusions validator, and the excluded anchored main lift is replaced', () => {
  const c = loadCases().find((x) => x.name === 'exclusions-anchored-main-4d');
  assert.ok(c?.excluded);
  const g = generateCase(c);
  const excluded = c.excluded;
  const input: EvalInput = { profile: c.profile, skeleton: g.skeleton, plan: g.plan, schedule: g.schedule, bank: g.bank, history: g.history, candidates: g.candidates, excluded };
  const verdict = check('exclusions', input);
  assert.deepEqual([verdict.applicable, verdict.pass, verdict.failures], [true, true, []]);
  const priorMains = (g.history[0]?.exercises ?? []).filter((e) => e.role === 'main').map((e) => e.exerciseId);
  assert.ok(
    excluded.some((id) => priorMains.includes(id)),
    'one exclusion is a main lift of the prior block',
  );
  assert.ok(!g.plan.slots.some((p) => excluded.includes(p.exerciseId)));
  const offered = g.schedule.days.flatMap((d) => d.exercises.flatMap((e) => e.swapOptions.map((o) => o.id)));
  assert.ok(offered.length > 0 && !offered.some((id) => excluded.includes(id)));
  // The same block with the excluded lift put back in its slot fails.
  const main = g.plan.slots.find((p) => g.skeleton.days[p.day]?.slots[p.slot]?.role === 'main' && p.day === 0);
  assert.ok(main);
  const bad = structuredClone(g.schedule);
  const row = bad.days[0]?.exercises[main.slot];
  assert.ok(row);
  row.id = excluded.find((id) => priorMains.includes(id)) ?? '';
  assert.equal(check('exclusions', { ...input, schedule: bad }).pass, false);
});

test('the novelty validator fails a block that repeats the last one', () => {
  const c = loadCases().find((x) => x.priorBlocks > 0);
  assert.ok(c);
  const g = generateCase(c);
  const input: EvalInput = { profile: c.profile, skeleton: g.skeleton, plan: g.plan, schedule: g.schedule, bank: g.bank, history: g.history, candidates: g.candidates };
  assert.equal(check('novelty', input).applicable, true);
  const newest = g.history[0];
  assert.ok(newest);
  const same = {
    ...input,
    plan: { ...g.plan, slots: g.plan.slots.map((p) => ({ ...p, exerciseId: newest.exercises.find((e) => e.dayIndex === p.day && e.slotIndex === p.slot)?.exerciseId ?? p.exerciseId })) },
  };
  assert.equal(check('novelty', same).pass, false);
});

import assert from 'node:assert/strict';
import equipmentList from '../data/equipment.json' with { type: 'json' };
import { loadBank } from './bank.ts';
import { bandsFor } from './config.ts';
import type { ToolInput } from './model/schema.ts';
import { buildSkeleton } from './plan/skeleton.ts';
import { checkVolume, groupVolume } from './plan/volume.ts';
import type { FallbackResult } from './select/fallback.ts';
import { chooseDeterministic } from './select/fallback.ts';
import { prepareSkeleton } from './select/repair.ts';
import { realVolume, validatePlan } from './select/validate-plan.ts';
import type { BlockRecord, CandidateMap, Phase, PlanDay, Profile, Role, Skeleton, Slot, Violation, Warning } from './types.ts';

/** Narrow a possibly missing value in a test: fails with `what` instead of a later TypeError. */
export function must<T>(value: T | null | undefined, what: string): T {
  assert.ok(value !== null && value !== undefined, `expected ${what}`);
  return value;
}

/** Every equipment key the app knows. */
const ALL_EQUIPMENT: string[] = (equipmentList as { key: string }[]).map((e) => e.key);

const base = { experience: 'intermediate', goal: 'powerbuilding', days_min: 3, days_max: 3, session_minutes: 60 } as const;

/** Fixture profiles shared by the candidate, validator, fallback and pipeline tests. */
export const PROFILES: Record<string, Profile> = {
  // (a) intermediate powerbuilding, commercial gym, 60 minutes
  a: { ...base, equipment: ALL_EQUIPMENT, avoid_equipment: [], injuries: [] },
  // (b) beginner, home dumbbells and bench
  b: {
    ...base,
    experience: 'beginner',
    goal: 'general_fitness',
    session_minutes: 45,
    equipment: ['dumbbells', 'adjustable_bench', 'floor_mat'],
    avoid_equipment: [],
    injuries: [],
  },
  // (c) bodyweight only
  c: { ...base, goal: 'general_fitness', equipment: ['floor_mat', 'no_equipment'], avoid_equipment: [], injuries: [] },
  // (d) intermediate with a shoulder injury
  d: { ...base, equipment: ALL_EQUIPMENT, avoid_equipment: [], injuries: ['shoulder'] },
  // (e) intermediate avoiding the barbell and the Smith machine
  e: { ...base, equipment: ALL_EQUIPMENT, avoid_equipment: ['barbell', 'smith_machine'], injuries: [] },
  // (f) advanced 4-day
  f: { ...base, experience: 'advanced', days_min: 4, days_max: 4, session_minutes: 75, equipment: ALL_EQUIPMENT, avoid_equipment: [], injuries: [] },
  // (g) the real equipment of the legacy user
  g: {
    ...base,
    days_min: 3,
    days_max: 4,
    equipment: [
      'dumbbells',
      'barbell',
      'ez_bar',
      'kettlebells',
      'trap_bar',
      'smith_machine',
      'leg_press',
      'hack_squat_machine',
      'leg_extension',
      'leg_curl',
      'seated_calf_raise',
      'standing_calf_raise',
      'adductor_abductor',
      'machine_shoulder_press',
      'pec_deck',
      'pulldown_machine',
      'machine_row',
      't_bar_row',
      'cable_crossover',
      'cable_system',
      'assisted_pullup_dip',
      'glute_kickback',
      'adjustable_bench',
      'preacher_curl',
      'back_extension_bench',
      'pullup_dip_station',
      'floor_mat',
      'ab_wheel',
      'stability_ball',
    ],
    avoid_equipment: [],
    injuries: [],
  },
};

/** The 11 exercises that all of the last 10 real blocks used. */
export const REPEATED_EXERCISES = [
  'smith-machine-squat',
  'wide-grip-articulated-pulldown',
  'unilateral-leg-curl',
  'unilateral-leg-extension',
  'machine-shoulder-press-neutral',
  'back-extension',
  'ab-wheel-rollout-with-support',
  'lower-abs-with-legs-extended',
  'jackknife-sit-up',
  'rowing-sit-up',
  'stability-ball-plank-rocking',
] as const;

/** A one-day skeleton from `[role, pattern, sets]` triples, for tests that need exact slots. */
export function oneDaySkeleton(slots: [Role, string, number][], { phase = 'volume', blockNumber = 5 }: { phase?: Skeleton['phase'] | undefined; blockNumber?: number } = {}): Skeleton {
  const day: PlanDay = {
    index: 0,
    title: 'Day',
    kind: 'core',
    estimatedMinutes: 0,
    slots: slots.map(
      ([role, pattern, sets], slot): Slot => ({
        slot,
        role,
        pattern,
        sets,
        repMin: 8,
        repMax: 10,
        restSeconds: 60,
        rotation: role === 'main' && phase !== 'variation' ? 'anchor' : 'rotate',
      }),
    ),
  };
  return { phase, blockNumber, days: [day], weeks: [], weeklyVolume: {}, warnings: [], applied: { bonusDayDropped: false, extraSets: 0 } };
}

/** History newest first from `{ number, source, ids }`; ids fill slots 0.. of day 0. */
export function makeHistory(blocks: { number: number; source?: 'coach' | 'legacy'; ids: string[]; pattern?: string }[]): BlockRecord[] {
  return blocks.map((b) => ({
    id: b.number,
    number: b.number,
    phase: 'volume',
    source: b.source ?? 'coach',
    fromDate: '',
    toDate: '',
    exercises: b.ids.map((exerciseId, slotIndex) => ({
      dayIndex: 0,
      slotIndex,
      exerciseId,
      role: 'accessory',
      pattern: b.pattern ?? 'p',
      sets: 3,
      repMin: 8,
      repMax: 10,
      restSeconds: 60,
    })),
  }));
}

/** Ten blocks that all used the same 11 exercises (as legacy history is stored: `legacy`, day 0). */
export function repeatedHistory(blocks = 10): BlockRecord[] {
  return makeHistory(Array.from({ length: blocks }, (_, i) => ({ number: blocks - i, source: 'legacy' as const, ids: [...REPEATED_EXERCISES] })));
}

export interface PipelineRun {
  skeleton: Skeleton;
  candidates: CandidateMap;
  result: FallbackResult;
  violations: Violation[];
  /** `pool_starved` warnings from the candidate step. */
  warnings: Warning[];
}

/** buildSkeleton, prepareSkeleton (candidates and repair), chooseDeterministic, validatePlan. `skeleton` is the one with its sets sized to the chosen exercises. */
export function runPipeline({
  profile,
  history = [],
  seed = 1,
  phase = 'volume',
  blockNumber = 11,
}: {
  profile: Profile;
  history?: BlockRecord[];
  seed?: number;
  phase?: Phase | undefined;
  blockNumber?: number;
}): PipelineRun {
  const bank = loadBank();
  const base = buildSkeleton({ profile, phase, blockNumber, bank });
  const { skeleton, candidates, warnings } = prepareSkeleton({ skeleton: base, profile, bank, history });
  const result = chooseDeterministic({ skeleton, candidates, profile, bank, history, seed });
  const violations = validatePlan({ plan: result.plan, skeleton: result.skeleton, candidates, profile, bank, history });
  return { skeleton: result.skeleton, candidates, result, violations, warnings };
}

/**
 * A model answer that passes the schema and the validator with no violation: the first candidate
 * of every slot, swapped slot by slot until the real exercise volume is inside the bands.
 */
export function modelAnswer({
  skeleton,
  candidates,
  profile,
  brief = (title: string) => `Focus on ${title}. Keep two reps in reserve.`,
}: {
  skeleton: Skeleton;
  candidates: CandidateMap;
  profile: Profile;
  brief?: (title: string) => string;
}): ToolInput {
  const bank = loadBank();
  const keys = Object.keys(candidates);
  const pick: Record<string, string> = Object.fromEntries(keys.map((k) => [k, (candidates[k] as { id: string }[])[0]?.id as string]));
  const plan = () => ({
    blockNumber: skeleton.blockNumber,
    slots: keys.map((k) => ({ day: Number(k.split(':')[0]), slot: Number(k.split(':')[1]), exerciseId: pick[k] as string })),
  });
  const bands = bandsFor(profile, skeleton.applied.setsScale ?? 1);
  const gap = () => checkVolume(groupVolume(realVolume(plan(), bank, skeleton)), bands).reduce((n, m) => n + Math.max(m.min - m.volume, m.volume - m.max), 0);
  let best = gap();
  for (let pass = 0; pass < 8 && best > 0; pass++) {
    for (const k of keys) {
      for (const c of candidates[k] ?? []) {
        const before = pick[k] as string;
        pick[k] = c.id;
        const g = gap();
        if (g < best) best = g;
        else pick[k] = before;
      }
    }
  }
  return {
    days: skeleton.days.map((d) => ({ index: d.index, coach_brief: brief(d.title) })),
    choices: Object.fromEntries(keys.filter((k) => (candidates[k]?.length ?? 0) > 1).map((k) => [k, pick[k] as string])),
    coach_note: 'Variety is up this block.\nSets and reps follow the plan.',
    flags: [],
  };
}

import type { Goal, Role } from '../types.ts';

export { FREQUENCY_GROUPS, FREQUENCY_MIN_SETS } from '../config.ts';

/**
 * The quality standard the eval validators hold a plan to. It is written down here, apart from the
 * planner's own tables in `coach/config.ts`, so a planner change cannot move the goalposts: the
 * planner must land inside these windows, and a window is only edited with a reason.
 *
 * A window is the widest range an experienced coach would still call right for the goal; the
 * planner aims for the middle of it.
 */
export interface Window {
  min: number;
  max: number;
}

interface RoleStandard {
  /** Allowed `rep_min` and `rep_max`: both ends of the prescribed range must sit inside it. */
  reps: Window;
  /** Allowed rest between sets, seconds. */
  rest: Window;
}

export type GoalStandard = Record<Role, RoleStandard>;

const w = (min: number, max: number): Window => ({ min, max });

const STRENGTH: GoalStandard = {
  main: { reps: w(2, 6), rest: w(150, 300) },
  secondary: { reps: w(4, 8), rest: w(105, 240) },
  accessory: { reps: w(6, 12), rest: w(60, 150) },
  isolation: { reps: w(8, 15), rest: w(45, 120) },
  core: { reps: w(8, 20), rest: w(20, 90) },
};
const HYPERTROPHY: GoalStandard = {
  main: { reps: w(5, 12), rest: w(105, 210) },
  secondary: { reps: w(6, 15), rest: w(75, 150) },
  accessory: { reps: w(8, 20), rest: w(45, 120) },
  isolation: { reps: w(10, 25), rest: w(30, 90) },
  core: { reps: w(8, 20), rest: w(20, 90) },
};
const POWERBUILDING: GoalStandard = {
  main: { reps: w(3, 10), rest: w(120, 240) },
  secondary: { reps: w(5, 12), rest: w(90, 180) },
  accessory: { reps: w(8, 15), rest: w(60, 120) },
  isolation: { reps: w(10, 20), rest: w(30, 90) },
  core: { reps: w(8, 20), rest: w(20, 90) },
};
/** Fat loss and general fitness: moderate loads, shorter rests, more reps in reserve. */
const CONDITIONING: GoalStandard = {
  main: { reps: w(6, 15), rest: w(60, 150) },
  secondary: { reps: w(8, 15), rest: w(45, 120) },
  accessory: { reps: w(10, 20), rest: w(30, 90) },
  isolation: { reps: w(10, 25), rest: w(30, 75) },
  core: { reps: w(8, 20), rest: w(20, 90) },
};
const MAINTENANCE: GoalStandard = {
  main: { reps: w(3, 10), rest: w(105, 240) },
  secondary: { reps: w(5, 12), rest: w(90, 180) },
  accessory: { reps: w(8, 15), rest: w(60, 120) },
  isolation: { reps: w(10, 20), rest: w(30, 90) },
  core: { reps: w(8, 20), rest: w(20, 90) },
};

/** One standard for every goal the app has: a new goal fails to compile until it has a window here. */
export const GOAL_STANDARDS: Record<Goal, GoalStandard> = {
  strength: STRENGTH,
  hypertrophy: HYPERTROPHY,
  powerbuilding: POWERBUILDING,
  fat_loss: CONDITIONING,
  general_fitness: CONDITIONING,
  maintenance: MAINTENANCE,
};

/** A timed hold is prescribed in seconds: a hold shorter than this or longer than that is not a useful set. (The planner's own range is `HOLD_SECONDS` in `coach/config.ts`; this is the window it must stay inside.) */
export const HOLD_WINDOW: Window = w(15, 90);

/** Session time may run this far over the person's session length (warm-up included). */
export const TIME_TOLERANCE = 1.1;

/** Slot role order inside a day: a lower number goes earlier. */
export const ROLE_ORDER: Record<Role, number> = { main: 0, secondary: 1, accessory: 2, isolation: 3, core: 4 };

/** Weekly pull sets over push sets: below the first a plan is push-heavy, above the second pull-heavy to excess. */
export const PUSH_PULL_RATIO: Window = w(0.8, 2);

/** Weekly sets of one exercise are not limited here; the number of times it may appear in a week is. */
export const MAX_PER_WEEK = 2;

/** Single-joint patterns, written out here and not imported from the planner: an isolation exercise never opens a day and never comes before a compound one. */
export const ISOLATION_PATTERNS: readonly string[] = [
  'chest-fly',
  'rear-delt',
  'lateral-delt',
  'knee-extension',
  'knee-flexion',
  'calf-raise',
  'hip-abduction-adduction',
  'elbow-flexion',
  'elbow-extension',
  'core-flexion',
  'core-anti-extension',
  'core-anti-rotation',
  'core-lateral',
];

/**
 * The bank `contra` tags an exercise must not carry for each injury, written by hand (not read from the planner's
 * `INJURY_BLOCKS`). The injury check is only as strict as this list, so a tag the planner forgot is still caught here.
 */
export const INJURY_CONTRA: Record<string, readonly string[]> = {
  shoulder: ['overhead', 'shoulder-extension-loaded'],
  neck: ['overhead'],
  elbow: ['elbow-load'],
  wrist: ['wrist-load'],
  'lower-back': ['lumbar-load'],
  knee: ['deep-knee-flexion', 'impact'],
  hip: ['deep-knee-flexion'],
  other: [],
};

/**
 * Session time, estimated again from what the block prescribes (sets, reps or seconds, rest), with its own numbers and
 * not the planner's per-role table: a rep takes `SECONDS_PER_REP`, every set `SET_SETTLE_SECONDS` to get into position,
 * every exercise `EXERCISE_SETUP_SECONDS` to set up, the warm-up `WARMUP`. A hold counts its own seconds.
 */
const SECONDS_PER_REP = 3;
const SET_SETTLE_SECONDS = 12;
const EXERCISE_SETUP_SECONDS = 60;
export const WARMUP_MINUTES = 5;

/** Minutes for the exercises of one day: the work of every set, its rest and the setup of each exercise, without the warm-up. */
export function dayMinutes(exercises: readonly { sets: number; rep_min: number; rep_max: number; rest_s: number; logging?: string | undefined }[]): number {
  let seconds = 0;
  for (const e of exercises) {
    const mid = (e.rep_min + e.rep_max) / 2;
    const work = e.logging === 'time' ? mid : mid * SECONDS_PER_REP + SET_SETTLE_SECONDS;
    seconds += e.sets * (work + e.rest_s) + EXERCISE_SETUP_SECONDS;
  }
  return seconds / 60;
}

/** A beginner's or returning lifter's main lift: written by hand. Patterns that are stable and bilateral, and names that are not (dips, pull-ups, overhead presses, hip thrusts, one-sided lifts). */
export const BEGINNER_MAIN_PATTERNS: readonly string[] = ['squat', 'hinge', 'horizontal-push', 'horizontal-pull', 'vertical-pull'];
export const BEGINNER_MAIN_BANNED_NAME = /\b(dips?|pull-?ups?|chin-?ups?|overhead|military|hip thrusts?|single|one-arm|one-leg|split|bulgarian)\b/i;

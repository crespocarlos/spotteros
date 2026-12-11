import coachBands from '../data/coach-bands.json' with { type: 'json' };
import type { Language } from '../lib/i18n/language.ts';
import type { Band, Experience, Goal, Phase, ProfileInput, Role } from './types.ts';
import { RunError } from './types.ts';

/** Phases cycle volume -> intensity -> variation -> volume. */
export const PHASE_CYCLE: readonly Phase[] = ['volume', 'intensity', 'variation'];

/** Injury tag to the bank `contra` tags it blocks. `other` blocks nothing by tag. */
export const INJURY_BLOCKS: Record<string, readonly string[]> = {
  shoulder: ['overhead', 'shoulder-extension-loaded'],
  elbow: ['elbow-load'],
  wrist: ['wrist-load'],
  'lower-back': ['lumbar-load'],
  knee: ['deep-knee-flexion', 'impact'],
  hip: ['deep-knee-flexion'],
  neck: ['overhead'],
  other: [],
};

/** `contra` tags no injury blocks, each with the reason. Empty: every bank tag is blocked. */
export const UNBLOCKED_BY_DESIGN: Record<string, string> = {};

/** Patterns that train one joint: in a day they come after every multi-joint pattern. */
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

/** Muscle groups a person with two or more training days should hit on two separate days. */
export const FREQUENCY_GROUPS: readonly BandGroup[] = ['Chest', 'Back', 'Quads', 'Hamstrings'];
/** Weighted hard sets (primary 1, secondary 0.5) that make a day count as training a group. */
export const FREQUENCY_MIN_SETS = 2;

export const MAX_CANDIDATES = 6;
/** Alternatives stored with each schedule exercise, which the app may swap to for the rest of the block: same movement first, then same muscles. */
export const MAX_SWAP_OPTIONS = 4;
/** Share of rotating slots (with 3 or more candidates) that must change. */
export const NOVELTY_MIN = 0.6;
/** An exercise may appear at most this many times in one training week. */
export const MAX_PER_WEEK = 2;
/**
 * Rotation pool size: a slot needs this many candidates to count towards novelty, a pool under it
 * raises `pool_starved`, and rotation re-admits recent exercises until a slot has this many.
 */
export const MIN_ROTATION_POOL = 3;
/** A gap of at least this many days since the last logged workout, after a block below the adherence floor, is a return from a break (the app's `isLongBreak` uses 14 too). */
export const RETURNING_GAP_DAYS = 14;
/** A returning person's block is built at this share of the usual sets (weekly bands scale with it): week 1 is lighter. */
export const RETURNING_SETS_SCALE = 0.7;
/** The fewest sets a slot keeps when the returning scale is applied (core work may drop to one). */
export const RETURNING_MIN_SETS = 2;

/** Patterns whose `main` lift is stable and bilateral: what a beginner or a returning lifter's main slot is drawn from. */
export const STABLE_MAIN_PATTERNS: readonly string[] = ['squat', 'hinge', 'horizontal-push', 'horizontal-pull', 'vertical-pull'];
/** Equipment that makes a movement bodyweight-loaded and hard to scale (dips, pull-ups, chin-ups): never a beginner's main. */
export const BODYWEIGHT_LOADED_EQUIPMENT: readonly string[] = ['pullup_dip_station'];
/** A hinge main must be a loaded compound (deadlift type, fatigue at least this): a hip thrust is a glute accessory, not the hinge lift. */
export const STABLE_HINGE_MIN_FATIGUE = 3;

/** The most sets one exercise gets from balancing: four, or three for an isolation exercise in a day that has a main lift (it follows the main). */
const MAX_SETS = 4;
const MAX_SETS_AFTER_MAIN = 3;
export const setsCap = (role: Role, dayHasMain: boolean): number => (role === 'isolation' && dayHasMain ? MAX_SETS_AFTER_MAIN : MAX_SETS);

/** Stalled exercises that may be rotated out in one block; the rest stay (rotating many at once ends every lift's progression). */
export const MAX_FORCED_ROTATIONS = 3;
/** Single-slot swaps the fallback may try when repairing soft violations. */
export const MAX_FALLBACK_SWAPS = 50;

/**
 * Version of the prompt: `prompts/system.md`, the language sections (`languageSection` and `PROMPT_LANGUAGES` in
 * coach/model/generate.ts) and the tool contract. Bump it on any change to one of them.
 */
export const PROMPT_VERSION = 'coach-3.3.2';
/**
 * The prompt version a block or a recording stores: `PROMPT_VERSION`, plus `+<language>` when the prompt carries a
 * language section (`languageSection`, coach/model/generate.ts), so an English and a pt-BR answer never compare as one.
 */
export const promptVersionFor = (language: Language): string => (language === 'en' ? PROMPT_VERSION : `${PROMPT_VERSION}+${language}`);
/** Model used unless `COACH_MODEL` or `--model` says otherwise. */
export const DEFAULT_MODEL = 'claude-sonnet-5-5';
export const MAX_ATTEMPTS = 3;
/**
 * Output cap per call. Thinking tokens count against it, and the answer itself (about 25 choices, a brief
 * per day and a note) takes 1.5 to 2k, so the old 4096 left little room for any thinking.
 */
export const MAX_OUTPUT_TOKENS = 8192;
/**
 * Thinking effort for the model call. The task is a constrained choice among ranked candidates plus short
 * text, not open reasoning: `medium` instead of the model's default (`high` on Sonnet 5.5). Not measured:
 * see docs/coach-quality.md for the command that compares it.
 */
const MODEL_EFFORT = 'medium' as const;
const EFFORTS = ['low', 'medium', 'high'] as const;
/**
 * The effort for a run: `COACH_EFFORT` ('low', 'medium', 'high', or 'off' to send no `output_config` and
 * leave it to the model) when set, else `MODEL_EFFORT`. Null means none is sent. Anything else is an error,
 * so a typo cannot silently change what a run costs.
 */
export function modelEffort(value: string | undefined = undefined): (typeof EFFORTS)[number] | null {
  const v = value?.trim().toLowerCase();
  if (!v) return MODEL_EFFORT;
  if (v === 'off') return null;
  const found = EFFORTS.find((e) => e === v);
  if (!found) throw new RunError(`COACH_EFFORT must be one of low, medium, high or off (got "${value}")`);
  return found;
}
/** The scheduled run builds at most this many blocks in one run (COACH_MAX_USERS_PER_RUN overrides it): a spike means something is wrong, not that everyone needs a block. */
export const DEFAULT_MAX_USERS_PER_RUN = 25;
/** The limit from `COACH_MAX_USERS_PER_RUN` (a whole number of at least 1); unset or empty gives the default. */
export function maxUsersPerRun(value: string | undefined = undefined): number {
  const v = value?.trim();
  if (!v) return DEFAULT_MAX_USERS_PER_RUN;
  if (!/^\d+$/.test(v) || Number(v) < 1) throw new RunError(`COACH_MAX_USERS_PER_RUN must be a whole number of at least 1 (got "${value}")`);
  return Number(v);
}
/**
 * `COACH_FALLBACK_ONLY`: 'true' makes every `coach:run` plan with the deterministic planner, as `--fallback-only` does:
 * no model call, no key. Unset, empty or 'false' leave it off. Anything else is an error, so a typo cannot silently
 * switch the model on or off.
 */
export function fallbackOnlyMode(value: string | undefined = undefined): boolean {
  const v = value?.trim().toLowerCase();
  if (!v || v === 'false') return false;
  if (v === 'true') return true;
  throw new RunError(`COACH_FALLBACK_ONLY must be true or false (got "${value}")`);
}
/** Input tokens summed over the attempts of one run; past it no further attempt is made. */
export const MAX_RUN_INPUT_TOKENS = 60000;
/**
 * Per request, in milliseconds. A call is not streamed, so it must outlast a full answer: the output cap
 * (8192 tokens, thinking included) at the 70 or so tokens a second a long answer runs at is about two minutes.
 */
export const REQUEST_TIMEOUT_MS = 120000;
/** Waits before the uncounted retries after a 429 or 529. */
export const OVERLOAD_BACKOFF_MS: readonly number[] = [2000, 8000];
/** Time for one person's database reads, fallback and save, on top of the model calls. */
const PERSON_OVERHEAD_MS = 60000;
/**
 * A heuristic for "worth starting": a person is started only while one full model call plus the database work (3 minutes)
 * is left of the run's time budget. It is not the guarantee. That is the per-call cut: every model call's timeout is cut to
 * what is left (`generateBlock`), and no attempt or overload wait starts once the budget is spent (the person is deferred).
 */
export const PERSON_RESERVE_MS = REQUEST_TIMEOUT_MS + PERSON_OVERHEAD_MS;

/**
 * How many days a request for a new block may wait before its deferral or model-down skip alerts (`coach/run/batch.ts`);
 * the alert's wording says the same number (`coach/run/alerts.ts`). The person keeps their current block meanwhile.
 */
export const REQUEST_URGENT_AFTER_DAYS = 2;

/** Wall-clock minutes for a whole run unless `COACH_TIME_BUDGET_MINUTES` says otherwise: under the workflow step's 30-minute timeout. */
const DEFAULT_TIME_BUDGET_MINUTES = 25;
/** A few people must fit in the budget (`PERSON_RESERVE_MS` is 3 minutes each at worst before the cut). */
const MIN_TIME_BUDGET_MINUTES = 10;
/**
 * Must stay below the generator step's `timeout-minutes: 30` in .github/workflows/generate-workout.yml (checked by
 * scripts/workflows.test.ts): the run has to end, and write its summary and alert, before GitHub kills the step.
 */
export const MAX_TIME_BUDGET_MINUTES = 28;
/**
 * The run's time budget from `COACH_TIME_BUDGET_MINUTES` (a whole number of minutes, 10 to 28); unset or empty gives
 * the default. Anything else is an error.
 */
export function timeBudgetMinutes(value: string | undefined = undefined): number {
  const v = value?.trim();
  if (!v) return DEFAULT_TIME_BUDGET_MINUTES;
  if (!/^\d+$/.test(v) || Number(v) < MIN_TIME_BUDGET_MINUTES || Number(v) > MAX_TIME_BUDGET_MINUTES) {
    throw new RunError(`COACH_TIME_BUDGET_MINUTES must be a whole number from ${MIN_TIME_BUDGET_MINUTES} to ${MAX_TIME_BUDGET_MINUTES} (got "${value}")`);
  }
  return Number(v);
}
/** Pending session notes sent to the model: the newest ones, each cut to this length. */
export const MAX_SESSION_NOTES = 10;
export const MAX_SESSION_NOTE_CHARS = 500;
/** Exercise feedback sent to the model (notes and "hurts" ratings since the previous block): the newest ones, each note cut to this length. */
export const MAX_FEEDBACK_NOTES = 10;
export const MAX_FEEDBACK_NOTE_CHARS = 300;
/** HTTP statuses a retry cannot fix (bad request, key or model): the run goes straight to the fallback. */
export const FATAL_STATUSES: readonly number[] = [400, 401, 403, 404];
/** Rough characters per token, to size the retry text before it is sent. */
export const CHARS_PER_TOKEN = 3;
export const MAX_BRIEF_CHARS = 280;
export const MAX_NOTE_CHARS = 600;
export const MAX_FLAG_CHARS = 200;
export const MAX_FLAGS = 6;
export const FLAG_CODES = ['notes_ignored', 'request_unsatisfiable', 'plan_concern', 'data_gap'] as const;

/** How many past blocks the generator loads: enough to see a streak of 10. */
export const HISTORY_BLOCKS = 12;

/** Weeks in a block unless `COACH_BLOCK_WEEKS` says otherwise. */
export const DEFAULT_BLOCK_WEEKS = 4;
export const MIN_BLOCK_WEEKS = 2;
export const MAX_BLOCK_WEEKS = 8;
/**
 * The block length from `COACH_BLOCK_WEEKS` (a whole number of weeks, 2 to 8); unset or empty gives the
 * default. Anything else is an error, so a typo cannot silently change every person's block. A block is
 * `weeks * 7` days and its deload is always its last week.
 */
export function blockWeeks(value: string | undefined = undefined): number {
  const v = value?.trim();
  if (!v) return DEFAULT_BLOCK_WEEKS;
  if (!/^\d+$/.test(v) || Number(v) < MIN_BLOCK_WEEKS || Number(v) > MAX_BLOCK_WEEKS) {
    throw new RunError(`COACH_BLOCK_WEEKS must be a whole number from ${MIN_BLOCK_WEEKS} to ${MAX_BLOCK_WEEKS} (got "${value}")`);
  }
  return Number(v);
}
export const DELOAD_SETS_MULTIPLIER = 0.6;
export const DELOAD_LOAD_MULTIPLIER = 0.9;

export const SETUP_SECONDS = 60;
export const WARMUP_MINUTES = 5;

/** Seconds of work per set. */
export const WORK_SECONDS: Record<Role, number> = {
  main: 40,
  secondary: 40,
  accessory: 40,
  isolation: 30,
  core: 30,
};

export type RepTable = Record<Role, { default: [number, number]; intensity: [number, number] }>;
export type RestTable = Record<Role, { default: number; intensity: number }>;

/** [min, max] reps by role; the powerbuilding table, which `GOAL_REPS` overrides per goal. Variation uses the volume ranges. */
const REP_RANGES: RepTable = {
  main: { default: [6, 8], intensity: [3, 6] },
  secondary: { default: [8, 10], intensity: [6, 8] },
  accessory: { default: [10, 15], intensity: [8, 12] },
  isolation: { default: [12, 20], intensity: [10, 15] },
  core: { default: [10, 15], intensity: [8, 12] },
};

const REST_SECONDS: RestTable = {
  main: { default: 150, intensity: 180 },
  secondary: { default: 105, intensity: 120 },
  accessory: { default: 75, intensity: 75 },
  isolation: { default: 50, intensity: 50 },
  core: { default: 40, intensity: 40 },
};

const CONDITIONING_REPS: RepTable = {
  main: { default: [8, 12], intensity: [6, 10] },
  secondary: { default: [10, 12], intensity: [8, 12] },
  accessory: { default: [12, 15], intensity: [10, 15] },
  isolation: { default: [12, 20], intensity: [12, 15] },
  core: { default: [12, 15], intensity: [10, 15] },
};
const CONDITIONING_REST: RestTable = {
  main: { default: 90, intensity: 120 },
  secondary: { default: 75, intensity: 90 },
  accessory: { default: 60, intensity: 60 },
  isolation: { default: 45, intensity: 45 },
  core: { default: 30, intensity: 30 },
};

/**
 * Rep ranges by goal. Strength works heavier and rests longer, hypertrophy sits in the middle,
 * fat loss and general fitness use moderate loads and short rests, maintenance and powerbuilding
 * use the base table. `coach/evals/standards.ts` holds the windows these must stay inside.
 */
export const GOAL_REPS: Record<Goal, RepTable> = {
  powerbuilding: REP_RANGES,
  maintenance: {
    main: { default: [5, 8], intensity: [4, 6] },
    secondary: { default: [6, 10], intensity: [6, 8] },
    accessory: { default: [8, 12], intensity: [8, 12] },
    isolation: { default: [10, 15], intensity: [10, 15] },
    core: { default: [10, 15], intensity: [8, 12] },
  },
  strength: {
    main: { default: [4, 6], intensity: [2, 5] },
    secondary: { default: [6, 8], intensity: [4, 6] },
    accessory: { default: [8, 12], intensity: [6, 10] },
    isolation: { default: [10, 15], intensity: [8, 12] },
    core: { default: [10, 15], intensity: [8, 12] },
  },
  hypertrophy: {
    main: { default: [6, 10], intensity: [5, 8] },
    secondary: { default: [8, 12], intensity: [6, 10] },
    accessory: { default: [10, 15], intensity: [8, 12] },
    isolation: { default: [12, 20], intensity: [10, 15] },
    core: { default: [10, 15], intensity: [8, 12] },
  },
  fat_loss: CONDITIONING_REPS,
  general_fitness: CONDITIONING_REPS,
};

export const GOAL_REST: Record<Goal, RestTable> = {
  powerbuilding: REST_SECONDS,
  maintenance: REST_SECONDS,
  strength: {
    main: { default: 180, intensity: 240 },
    secondary: { default: 120, intensity: 150 },
    accessory: { default: 90, intensity: 90 },
    isolation: { default: 60, intensity: 60 },
    core: { default: 45, intensity: 45 },
  },
  hypertrophy: REST_SECONDS,
  fat_loss: CONDITIONING_REST,
  general_fitness: CONDITIONING_REST,
};

/** At this session length or less, strength and powerbuilding rests are capped so the protected lifts fit. */
export const SHORT_SESSION_MINUTES = 45;
/**
 * The longest rest, seconds, a short session (`SHORT_SESSION_MINUTES` or less) keeps for each role. Each cap is still inside
 * the eval's window for the goal (`coach/evals/standards.ts`): a coach would shorten rests before skipping the heavy lift.
 */
export const SHORT_SESSION_REST_CAP: Partial<Record<Goal, Record<Role, number>>> = {
  strength: { main: 150, secondary: 105, accessory: 60, isolation: 45, core: 30 },
  powerbuilding: { main: 120, secondary: 90, accessory: 60, isolation: 45, core: 30 },
};

/** A timed hold (plank, hollow hold) is prescribed in seconds, not reps: [min, max] for the volume and intensity phases. */
export const HOLD_SECONDS: { default: [number, number]; intensity: [number, number] } = { default: [20, 40], intensity: [30, 45] };

/** Muscle groups the weekly volume is checked against. */
export const BAND_GROUPS = ['Chest', 'Back', 'Quads', 'Hamstrings', 'Glutes', 'Side+Rear-Delts', 'Biceps', 'Triceps', 'Abs', 'Calves'] as const;
export type BandGroup = (typeof BAND_GROUPS)[number];

/**
 * The banded groups each injury touches. Rebalance never raises one of these above its band minimum: a person with a
 * sore shoulder gets the least volume the band allows there, never a top-up. `other` names no region.
 */
export const INJURY_GROUPS: Record<string, readonly BandGroup[]> = {
  shoulder: ['Chest', 'Side+Rear-Delts', 'Triceps'],
  neck: ['Side+Rear-Delts'],
  elbow: ['Biceps', 'Triceps'],
  wrist: ['Biceps', 'Triceps'],
  'lower-back': ['Back', 'Hamstrings', 'Glutes'],
  knee: ['Quads', 'Calves'],
  hip: ['Glutes', 'Hamstrings'],
  other: [],
};

/**
 * The bands and thresholds shared with the app live in `data/coach-bands.json`; the Progress charts read the same file
 * (`frontend/src/stats/bands.ts`) and a test keeps both readers equal. Intermediate bands (hard sets per week).
 */
export const BASE_BANDS = coachBands.volume.groups as Record<BandGroup, Band>;

/** Which muscles make up each banded group. */
export const GROUP_MUSCLES = coachBands.volume.groupMuscles as Record<BandGroup, readonly string[]>;

/** Groups that experience and goal multipliers leave alone. */
const UNSCALED_GROUPS = coachBands.volume.unscaledGroups as readonly BandGroup[];

const EXPERIENCE_MULTIPLIER = coachBands.volume.experienceMultiplier as Record<Experience, number>;
const MAINTENANCE_MULTIPLIER = coachBands.volume.maintenanceMultiplier;

/** Share of the planned workouts below which the next block drops its bonus day. */
export const ADHERENCE_FLOOR = coachBands.adherence.floor;
/** An average effort at or above this is high (two such ratings in a row start a deload early). */
export const HIGH_EFFORT = coachBands.effort.high;
/** An average effort at or below this is low (accessories get extra sets). */
export const LOW_EFFORT = coachBands.effort.low;
/** How many of the latest effort ratings the coach reads. */
export const RECENT_EFFORTS = coachBands.effort.recentCount;
/** An exercise skipped in more than this share of the workouts that planned it is replaced. */
export const SKIP_RATE_LIMIT = coachBands.skips.rateLimit;
/** A skip rate needs at least this many logged workouts that planned the exercise. */
export const SKIP_MIN_WORKOUTS = coachBands.skips.minWorkouts;

/** A workout longer than this was left running; the app and the coach both leave it out of every average. */
export const MAX_COUNTED_SECONDS = coachBands.durations.maxSeconds;

/**
 * The weekly hard-set bands for a person. `scale` shrinks them for a block that starts lighter (a person returning
 * from a break: `RETURNING_SETS_SCALE`); 1 is the usual band.
 */
export function bandsFor(profile: Pick<ProfileInput, 'experience' | 'goal'>, scale = 1): Record<BandGroup, Band> {
  const multiplier = EXPERIENCE_MULTIPLIER[profile.experience] * (profile.goal === 'maintenance' ? MAINTENANCE_MULTIPLIER : 1) * scale;
  const out = {} as Record<BandGroup, Band>;
  for (const group of BAND_GROUPS) {
    const base = BASE_BANDS[group];
    out[group] = UNSCALED_GROUPS.includes(group) ? { ...base } : { min: Math.round(base.min * multiplier), max: Math.round(base.max * multiplier) };
  }
  return out;
}

import { PublicError } from '../lib/errors.ts';

export type Phase = 'volume' | 'intensity' | 'variation';
export type Role = 'main' | 'secondary' | 'accessory' | 'isolation' | 'core';
export type Experience = 'beginner' | 'intermediate' | 'advanced';
export type Goal = 'powerbuilding' | 'hypertrophy' | 'strength' | 'fat_loss' | 'maintenance' | 'general_fitness';

export interface ProfileInput {
  experience: Experience;
  goal: Goal;
  days_min: number;
  days_max: number;
  session_minutes: number;
}

export interface Slot {
  slot: number;
  role: Role;
  pattern: string;
  sets: number;
  repMin: number;
  repMax: number;
  restSeconds: number;
  rotation: 'anchor' | 'rotate';
}

export interface PlanDay {
  index: number;
  title: string;
  kind: 'core' | 'bonus';
  slots: Slot[];
  estimatedMinutes: number;
}

export interface WeekPlan {
  week: number;
  kind: 'build' | 'deload';
  setsMultiplier: number;
  loadMultiplier: number;
}

export interface Warning {
  code: 'volume_band' | 'time_trim' | 'unreachable' | 'pool_starved';
  /** Day index, for warnings about one day (`time_trim`). */
  day?: number;
  /** Movement pattern, for `unreachable` and `pool_starved`. */
  pattern?: string;
  group?: string;
  volume?: number;
  min?: number;
  max?: number;
  message: string;
}

export interface Skeleton {
  phase: Phase;
  blockNumber: number;
  days: PlanDay[];
  weeks: WeekPlan[];
  weeklyVolume: Record<string, number>;
  warnings: Warning[];
  /** What the adjustments really did to this skeleton (an adjustment may have nothing to act on). */
  applied: AppliedAdjustments;
}

export interface AppliedAdjustments {
  /** The plan dropped a bonus day it would otherwise have had. */
  bonusDayDropped: boolean;
  /** Sets added in total across the accessory exercises. */
  extraSets: number;
  /** The share of the usual sets the block was built at (0.7 for a person back from a break), 1 when it was not scaled. */
  setsScale?: number;
}

export interface Adjustments {
  dropBonusDay?: boolean;
  extraAccessorySets?: number;
  removeLowestPriorityAccessory?: boolean;
  earlyDeload?: boolean;
  /** The person is back after a break: week 1 is built lighter and the mains are stable lifts. */
  returning?: boolean;
}

export interface BankEntry {
  id: string;
  name: string;
  aliases: string[];
  pattern: string;
  primary: string[];
  secondary: string[];
  equipment: string[];
  roles: Role[];
  fatigue: number;
  unilateral: boolean;
  variation: string[];
  contra: string[];
  cues: string;
  video_id: string | null;
}

export interface Band {
  min: number;
  max: number;
}

/** Template for one slot before phase rules are applied. */
export interface SlotTemplate {
  role: Role;
  pattern: string;
  sets: number;
}

export interface DayTemplate {
  title: string;
  kind: 'core' | 'bonus';
  slots: SlotTemplate[];
}

export interface PatternMuscles {
  primary: string;
  secondary: string[];
}

export interface Facts {
  adherence: number | null;
  avgSessionMinutes: number | null;
  sessionMinutesLimit: number;
  /** Session effort ratings 1 to 5, oldest first: the most recent rating is last. */
  recentEfforts: number[];
  avgEffort: number | null;
  skipRates: Record<string, number>;
  stalledExerciseIds: string[];
  /** Whole days from the last logged workout to now; null when there is none (or it is not known). */
  daysSinceLastSession?: number | null;
}

export interface AdaptResult extends Adjustments {
  dropCandidates: string[];
  forceRotate: string[];
  /** The person's exclusions (`exercise_exclusions`): removed from every pool like `dropCandidates`, and worded apart. */
  excluded?: string[];
  /** Where the person's ratings changed the block (`ratingsUsed`), for the "Used your ratings" reason. */
  ratings?: RatingsUsed;
}

/** Where the ratings changed the block against the newest coach block. */
export interface RatingsUsed {
  /** Disliked exercises of the newest coach block (a released anchor included) that left the plan entirely, in slot order. */
  replaced: string[];
  /** Liked picks new to their slot that would not have won it without the preference term, in slot order. */
  added: string[];
}

export interface BlockExercise {
  dayIndex: number;
  slotIndex: number;
  exerciseId: string;
  role: string;
  pattern: string;
  sets: number;
  repMin: number | null;
  repMax: number | null;
  restSeconds: number | null;
}

export interface BlockRecord {
  id: number;
  number: number;
  phase: Phase;
  source: 'coach' | 'legacy';
  fromDate: string;
  toDate: string;
  /** The slots as planned at the block's end: a slot swapped in the app (`schedule_swaps`) holds the replacement of its open swap. */
  exercises: BlockExercise[];
  /** Exercises a slot planned earlier in the block and no longer at its end (the saved one swapped away, an earlier replacement): the ledger counts them as used. */
  alsoPlanned?: BlockExercise[];
}

export interface LedgerEntry {
  /** Block numbers that used the exercise, newest first. */
  blocksUsed: number[];
  /** Consecutive blocks using it, counted back from the newest block (0 if the newest did not). */
  consecutive: number;
  lastBlock: number;
  lastRole: string;
  lastPattern: string;
}

/** The full training profile: the planner's fields plus equipment and injuries. */
export interface Profile extends ProfileInput {
  equipment: string[];
  avoid_equipment: string[];
  injuries: string[];
}

export interface Candidate {
  id: string;
  name: string;
  /** Not used in the newest two blocks. */
  novel: boolean;
  /** The only choice for an anchored main lift. */
  anchor: boolean;
}

/** Candidates per slot, keyed `"<dayIndex>:<slotIndex>"`. */
export type CandidateMap = Record<string, Candidate[]>;

export interface PlanSlot {
  day: number;
  slot: number;
  exerciseId: string;
}

export interface Plan {
  blockNumber: number;
  slots: PlanSlot[];
  briefs?: Record<number, string> | undefined;
  note?: string | undefined;
  flags?: { code: string; message: string }[] | undefined;
}

export interface Violation {
  rule: string;
  severity: 'hard' | 'soft';
  day: number | null;
  slot: number | null;
  detail: string;
}

/**
 * An error of the run's own whose message is safe where logs are public: it names a person only by short id, and
 * otherwise only fields, rules, indexes or configuration names. `reasonOf` (coach/run/batch.ts) prints its message,
 * as for every `PublicError`; any other error without a SQLSTATE or system code is printed as its type only.
 */
export class RunError extends PublicError {
  constructor(message: string) {
    super(message);
    this.name = 'RunError';
  }
}

export class NoValidPlanError extends Error {
  violations: Violation[];
  /** Tokens the model calls had used before the fallback also failed (set by `generateBlock`): the run's cost counts them. */
  usage?: { inputTokens: number; outputTokens: number };
  constructor(violations: Violation[]) {
    super(`no valid plan: ${violations.map((v) => `${v.rule} (${v.detail})`).join('; ')}`);
    this.name = 'NoValidPlanError';
    this.violations = violations;
  }
}

/** A slot no bank entry can fill for this profile. */
export interface Unfillable {
  day: number;
  slot: number;
  pattern: string;
  role: Role;
}

export type { Db, Queryable } from '../lib/db/client.ts';

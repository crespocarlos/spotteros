// The schedule JSON in `schedules.content`, as the app reads it: every field a block saved by an older coach may lack
// is optional. The coach writes a stricter shape that extends this one (`Schedule` in coach/run/schedule.ts), so tsc
// refuses a written field the app would read differently. The app reaches these through frontend/src/types.ts.
import type { LoggingKind } from '../logging/kind.ts';

export interface Exercise {
  name: string;
  prescription: string;
  rest: string;
  machine?: string;
  cues?: string;
  youtube_url?: string;
  /** The bank's primary muscles. */
  muscle_groups?: string[];
  /** The bank's secondary muscles (half a set each in the muscle chart, like the coach). */
  secondary_muscles?: string[];
  /** How its sets are logged (written by the coach; derived by `effectiveKind` in `frontend/src/utils/setEntries.ts` for older blocks). */
  logging?: LoggingKind;
  // Written by the coach since set logging; a block saved before it has none of these, and the
  // exercise is then keyed by name through `frontend/src/generated/exercise-ids.json`.
  /** The exercise bank id: what a logged set is keyed by. */
  id?: string;
  sets?: number;
  rep_min?: number;
  rep_max?: number;
  rest_s?: number;
  // Written by the coach since exercise options; a block saved before them has none, and offers no swap.
  /** The slot's day and position, as `block_exercises` numbers them: how a swap names the slot. */
  day_index?: number;
  slot_index?: number;
  /** Up to four exercises this slot may be swapped to for the rest of the block (not `Guidance.alternatives`). */
  swapOptions?: Exercise[];
  /** On a swap option: why it is offered, the slot's own movement or the same primary muscle. */
  match?: 'movement' | 'muscle';
  /** Set by `frontend/src/utils/applySwaps.ts` on a swapped slot: the exercise the coach planned there. */
  swappedFrom?: { id: string; name: string };
}

export interface Day {
  title: string;
  coach_brief?: string;
  estimated_minutes?: number;
  exercises: Exercise[];
}

/** One week of the block: build or deload, and its sets and load against week 1. */
export interface WeekPlanEntry {
  week: number;
  kind: 'build' | 'deload';
  sets_multiplier: number;
  load_multiplier: number;
}

/** Why the coach changed this block after the last one, in plain words. */
export interface Adaptation {
  code: string;
  text: string;
}

export interface Schedule {
  title: string;
  from_date: string;
  to_date: string;
  days: Day[];
  coach_note?: string;
  /** `blocks.id`, so a logged session can say which block it belongs to. */
  block_id?: number;
  adaptations?: Adaptation[];
  /** The 1-based weeks of the block that are lighter (the last week; the one before it too after an early deload). */
  deload_weeks?: number[];
  /** What each week asks against week 1 (written by the coach since the week plan; applied on read by `frontend/src/utils/weekPlan.ts`). */
  week_plan?: WeekPlanEntry[];
  /**
   * The shape version (`lib/schedule/version.ts`). Absent: version 0, a block saved before versioning, whose
   * optional fields are detected one by one. `parseSchedule` (`frontend/src/utils/scheduleGuard.ts`) refuses a version newer than the app knows.
   */
  schema_version?: number;
  /** What the coach used for this block (`CoachInputs` in coach/run/schedule.ts). Absent on older blocks. */
  inputs?: CoachInputs;
  /** The language the coach wrote the block in (the deployment's `language` then). Absent: English. */
  language?: string;
}

/** A compact summary of what a block was built from, as the coach stored it. Read defensively: any field may be off. */
export interface CoachInputs {
  profile?: {
    experience?: unknown;
    goal?: unknown;
    days_min?: unknown;
    days_max?: unknown;
    session_minutes?: unknown;
    equipment_count?: unknown;
  };
  /** Workouts logged over workouts planned, 0 to 1 (or above); null with nothing to count. */
  adherence?: unknown;
  /** Average effort rating, 1 to 5; null without ratings. */
  avg_effort?: unknown;
  /** `model` or `fallback`. */
  planner?: unknown;
  /** Present when the person asked for this block, with their reason (a `BlockRequestReason` or null). */
  request?: { reason?: unknown };
}

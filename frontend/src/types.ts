import type { LoggingKind } from '../../lib/logging/kind.ts'

export type { LoggingKind }
export interface Exercise {
  name: string
  prescription: string
  rest: string
  machine?: string
  cues?: string
  youtube_url?: string
  /** The bank's primary muscles. */
  muscle_groups?: string[]
  /** The bank's secondary muscles (half a set each in the muscle chart, like the coach). */
  secondary_muscles?: string[]
  /** How its sets are logged (written by the coach; derived by `utils/loggingOf` for older blocks). */
  logging?: LoggingKind
  // Written by the coach since set logging; a block saved before it has none of these, and the
  // exercise is then keyed by name through `generated/exercise-ids.json`.
  /** The exercise bank id: what a logged set is keyed by. */
  id?: string
  sets?: number
  rep_min?: number
  rep_max?: number
  rest_s?: number
  // Written by the coach since exercise options; a block saved before them has none, and offers no swap.
  /** The slot's day and position, as `block_exercises` numbers them: how a swap names the slot. */
  day_index?: number
  slot_index?: number
  /** Up to four exercises this slot may be swapped to for the rest of the block (not `Guidance.alternatives`). */
  swapOptions?: Exercise[]
  /** On a swap option: why it is offered, the slot's own movement or the same primary muscle. */
  match?: 'movement' | 'muscle'
  /** Set by `utils/applySwaps.ts` on a swapped slot: the exercise the coach planned there. */
  swappedFrom?: { id: string; name: string }
}

/** A video a person verified for an exercise (the bank's `guidance.videos`). */
export interface GuidanceVideo {
  id: string
  title: string
  channel: string
  verified_by: string
  verified_at: string
  start_s?: number
}

/** Another bank exercise that trains similar muscles: its id and its real name. */
export interface GuidanceAlternative {
  id: string
  name: string
}

/** The how-to text of one exercise, as `exercise_guidance` holds it (the bank's `guidance`). */
export interface Guidance {
  /** `draft` until a person has reviewed the text. */
  status: 'draft' | 'reviewed'
  /** True while the `find_it` line is a guess about gym layouts that nobody has checked. */
  needs_review?: boolean
  reviewed_by?: string
  reviewed_at?: string
  summary: string
  setup: string[]
  steps: string[]
  mistakes: string[]
  breathing: string
  safety: string
  find_it: string
  search_terms: string[]
  alternatives: GuidanceAlternative[]
  videos: GuidanceVideo[]
}

/** Guidance by bank id. */
export type GuidanceMap = Record<string, Guidance>

export interface Day {
  title: string
  coach_brief?: string
  estimated_minutes?: number
  exercises: Exercise[]
}

/** One week of the block: build or deload, and its sets and load against week 1. */
export interface WeekPlanEntry {
  week: number
  kind: 'build' | 'deload'
  sets_multiplier: number
  load_multiplier: number
}

/** Why the coach changed this block after the last one, in plain words. */
interface Adaptation {
  code: string
  text: string
}

export interface Schedule {
  title: string
  from_date: string
  to_date: string
  days: Day[]
  coach_note?: string
  /** `blocks.id`, so a logged session can say which block it belongs to. */
  block_id?: number
  adaptations?: Adaptation[]
  /** The 1-based weeks of the block that are lighter (the last week; the one before it too after an early deload). */
  deload_weeks?: number[]
  /** What each week asks against week 1 (written by the coach since the week plan; applied on read by `utils/weekPlan.ts`). */
  week_plan?: WeekPlanEntry[]
  /**
   * The shape version (`lib/schedule/version.ts`). Absent: version 0, a block saved before versioning, whose
   * optional fields are detected one by one. `parseSchedule` refuses a version newer than the app knows.
   */
  schema_version?: number
  /** What the coach used for this block (`CoachInputs` in coach/run/schedule.ts). Absent on older blocks. */
  inputs?: CoachInputs
  /** The language the coach wrote the block in (the deployment's `language` then). Absent: English. */
  language?: string
}

/** The reasons a person can give when asking for a new block (`request_new_block`). */
export type BlockRequestReason = 'too_hard' | 'too_easy' | 'wrong_equipment' | 'other'

/** A compact summary of what a block was built from, as the coach stored it. Read defensively: any field may be off. */
export interface CoachInputs {
  profile?: {
    experience?: unknown
    goal?: unknown
    days_min?: unknown
    days_max?: unknown
    session_minutes?: unknown
    equipment_count?: unknown
  }
  /** Workouts logged over workouts planned, 0 to 1 (or above); null with nothing to count. */
  adherence?: unknown
  /** Average effort rating, 1 to 5; null without ratings. */
  avg_effort?: unknown
  /** `model` or `fallback`. */
  planner?: unknown
  /** Present when the person asked for this block, with their reason (a `BlockRequestReason` or null). */
  request?: { reason?: unknown }
}

/** One set as logged: `exercise_key` is the bank id (or the normalized name when unknown). */
export interface SetInput {
  exercise_key: string
  set_index: number
  /** 0 for a bodyweight or timed set. */
  weight_kg: number
  /** Null for a timed set. */
  reps: number | null
  /** Only for a timed set. */
  seconds?: number | null
  rpe?: number | null
}

/** A stored set, as `session_sets` and `last_sets` return it. */
export interface SetRow {
  exercise_key: string
  session_id: number
  set_index: number
  weight_kg: number
  /** Null for a timed set. */
  reps: number | null
  /** Set for a timed set, else null. */
  seconds?: number | null
  rpe: number | null
}

/** The sets of the latest session in which an exercise was logged. */
export interface LastSets {
  session_id: number
  logged_at: string
  sets: SetRow[]
}

interface WorkoutDayStat {
  count: number
  total_seconds: number
  last_done?: string
  avg_effort: number | null
}

export type WorkoutLog = Record<string, Record<string, WorkoutDayStat>>

export interface SessionRow {
  id: number
  workout: string
  day: string
  duration_seconds: number
  logged_at: string
  effort: number | null
  user_id: string | null
  exercise_end_at: Record<string, string> | null
  // Written since set logging; an older session has none of these.
  started_at?: string | null
  block_id?: number | null
  /** Bank ids of the exercises completed. */
  exercises_done?: string[] | null
  client_id?: string | null
}

type HoldingSubState = 'post_generation' | 'waiting' | 'error' | 'escalated_timeout'

type EnrollmentStateValue =
  | 'active'
  | 'removed'
  | 'unknown'
  | 'needs_preferences'
  | 'preferences_holding'

export interface EnrollmentState {
  state: EnrollmentStateValue
  name?: string
  /** Why the person cannot continue, when the server said (a 403 or 409 from any function). */
  reason?: 'not_enrolled' | 'email_not_verified' | 'account_conflict'
  /** The privacy-notice version the person accepted (absent: none yet). */
  termsVersion?: string
  incompletePreferences?: boolean
  profileIncomplete?: boolean
  equipmentOutdated?: boolean
  holdingSubState?: HoldingSubState
}

export type Experience = 'beginner' | 'intermediate' | 'advanced'

export type Goal =
  | 'powerbuilding'
  | 'hypertrophy'
  | 'strength'
  | 'fat_loss'
  | 'maintenance'
  | 'general_fitness'

export type InjuryTag =
  | 'shoulder'
  | 'elbow'
  | 'wrist'
  | 'lower-back'
  | 'knee'
  | 'hip'
  | 'neck'
  | 'other'

// The training profile as the functions return it. `null` means "not set yet".
export interface Profile {
  experience: Experience | null
  goal: Goal | null
  days_min: number | null
  days_max: number | null
  session_minutes: number | null
  equipment: string[] | null
  avoid_equipment: string[] | null
  injuries: InjuryTag[] | null
  injury_note: string | null
  avoid_note: string | null
  favourites_note: string | null
  remarks: string | null
}

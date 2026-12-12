import type { LoggingKind } from '../../lib/logging/kind.ts'

// The schedule's shape has one owner, shared with the coach: lib/schedule/types.ts.
export type {
  CoachInputs,
  Day,
  Exercise,
  Schedule,
  WeekPlanEntry,
} from '../../lib/schedule/types.ts'
export type { LoggingKind }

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

/** The reasons a person can give when asking for a new block (`request_new_block`). */
export type BlockRequestReason = 'too_hard' | 'too_easy' | 'wrong_equipment' | 'other'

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

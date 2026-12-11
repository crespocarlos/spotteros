// The data every e2e test starts from: people (personas), a 4-day active block, a history of 55 workouts over
// four blocks (the two oldest saved before sessions carried a block_id) and the how-to text of the exercises. Shapes follow `frontend/src/types.ts` and what
// `frontend/src/data.ts` reads; dates are relative to today so "this week" and "last workout" read naturally.
import { loadInstance } from '../../frontend/brand-config.ts'
import { noticeDigest } from '../../frontend/operator-config.ts'
import { termsVersionFor } from '../../frontend/src/constants/copy.ts'
import type { EnrollmentState, Exercise, Guidance, Schedule } from '../../frontend/src/types.ts'

/**
 * The version the build under test asks people to accept: the template's, with the digest of the deployment's own
 * operator facts or language when they differ. The build has Google sign-in on (`VITE_GOOGLE_CLIENT_ID` in
 * playwright.config.ts).
 */
const INSTANCE = loadInstance(new URL('../../instance/', import.meta.url))
export const TERMS_VERSION = termsVersionFor(
  noticeDigest(INSTANCE.operator.facts, true, INSTANCE.language),
)

export const E2E_USER = { id: '5b1f4e0e-6f1a-4c63-9b6e-0e2e2e2e2e2e', email: 'sam@example.test' }

/** `YYYY-MM-DD` of today shifted by `days` (local date, like the app's `localToday`). */
const dayOffset = (days: number): string => {
  const d = new Date()
  d.setDate(d.getDate() + days)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** An ISO timestamp `days` ago at the given hour (UTC). */
const isoAt = (days: number, hour: number): string => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() - days)
  d.setUTCHours(hour, 0, 0, 0)
  return d.toISOString()
}

// ---------- the block ----------

const weightReps = (
  id: string,
  name: string,
  sets: number,
  min: number,
  max: number,
  rest: number,
  muscles: string[],
): Exercise => ({
  id,
  name,
  prescription: `${sets} / ${min} to ${max}`,
  rest: `${rest}s`,
  sets,
  rep_min: min,
  rep_max: max,
  rest_s: rest,
  logging: 'weight_reps',
  muscle_groups: muscles,
  secondary_muscles: ['Triceps'],
})

const bodyweight = (
  id: string,
  name: string,
  sets: number,
  reps: number,
  rest: number,
): Exercise => ({
  id,
  name,
  prescription: `${sets} / ${reps}`,
  rest: `${rest}s`,
  sets,
  rep_min: reps,
  rep_max: reps,
  rest_s: rest,
  logging: 'reps',
  muscle_groups: ['Chest'],
})

const timed = (
  id: string,
  name: string,
  sets: number,
  seconds: number,
  rest: number,
): Exercise => ({
  id,
  name,
  prescription: `${sets} / ${seconds} seconds`,
  rest: `${rest}s`,
  sets,
  rep_min: seconds,
  rep_max: seconds,
  rest_s: rest,
  logging: 'time',
  muscle_groups: ['Abs'],
})

/** The exercise ids the block and the history use (a bank id is what a logged set is keyed by). */
const BENCH = 'flat-barbell-bench-press'
const PUSH_UP = 'push-up'
const PLANK = 'plank'
const SQUAT = 'barbell-back-squat'

/** A realistic coach title that is long: it must wrap or fit on a 320 px screen, never be cut. */
export const LONG_DAY = 'Full body, core and conditioning'

/** A 4-day block that started 10 days ago: bodyweight, weight and reps, and timed exercises, one very long name. */
const activeBlock = (): Schedule => ({
  title: 'Workout 3',
  from_date: dayOffset(-10),
  to_date: dayOffset(17),
  block_id: 3,
  deload_weeks: [4],
  coach_note:
    'A steady build: the same lifts as last block with a little more weight where the last sets felt easy. Week 4 is lighter on purpose.',
  adaptations: [
    {
      code: 'volume_up',
      text: 'Added a set to the bench press because you finished every rep last block.',
    },
  ],
  // What the coach used (coach/run/schedule.ts `CoachInputs`): Plan's "What the coach used for this block".
  inputs: {
    profile: {
      goal: 'strength',
      experience: 'intermediate',
      days_min: 3,
      days_max: 4,
      session_minutes: 60,
      equipment_count: 6,
    },
    adherence: 0.83,
    avg_effort: 3.4,
    planner: 'model',
  },
  days: [
    {
      title: 'Upper body push',
      coach_brief: 'Press hard, keep the elbows at 45 degrees and stop two reps before failure.',
      estimated_minutes: 55,
      exercises: [
        weightReps(BENCH, 'Flat Barbell Bench Press', 4, 6, 8, 120, ['Chest']),
        weightReps(
          'standing-barbell-overhead-press',
          'Standing Barbell Overhead Press',
          3,
          6,
          8,
          90,
          ['Front-Delts'],
        ),
        weightReps(
          'incline-dumbbell-bench-press',
          'Incline Dumbbell Bench Press with Neutral Grip',
          3,
          8,
          12,
          90,
          ['Chest'],
        ),
        bodyweight(PUSH_UP, 'Push-up', 3, 12, 60),
        timed(PLANK, 'Plank', 3, 30, 45),
      ],
    },
    {
      title: 'Lower body',
      coach_brief: 'Brace before every rep and keep the knees in line with the toes.',
      estimated_minutes: 60,
      exercises: [
        weightReps(SQUAT, 'Barbell Back Squat', 4, 5, 7, 150, ['Quads']),
        weightReps('barbell-romanian-deadlift', 'Barbell Romanian Deadlift', 3, 8, 10, 120, [
          'Hamstrings',
        ]),
        weightReps('leg-press-calf-raise', 'Leg Press Calf Raise', 3, 12, 15, 60, ['Calves']),
      ],
    },
    {
      title: 'Upper body pull',
      estimated_minutes: 50,
      exercises: [
        weightReps('bent-over-barbell-row', 'Bent-Over Barbell Row', 4, 6, 8, 120, ['Back']),
        weightReps(
          'wide-grip-articulated-pulldown',
          'Wide Grip Articulated Pulldown',
          3,
          8,
          12,
          90,
          ['Back'],
        ),
        weightReps('standing-hammer-curl', 'Standing Hammer Curl', 3, 10, 12, 60, ['Biceps']),
      ],
    },
    {
      title: LONG_DAY,
      estimated_minutes: 45,
      exercises: [
        weightReps('goblet-squat', 'Goblet Squat', 3, 10, 12, 90, ['Quads']),
        bodyweight('bodyweight-reverse-lunge', 'Bodyweight Reverse Lunge', 3, 10, 60),
        timed('hollow-body-hold', 'Hollow Body Hold', 3, 20, 45),
      ],
    },
  ],
})

/**
 * The alternatives the coach stores per slot (`swapOptions`): id, name, equipment, muscles and why it is offered
 * (`match`: the same movement unless marked `muscle`). Plank has none that fit.
 */
const SWAP_OPTIONS: Record<
  string,
  [id: string, name: string, machine: string, muscles: string[], match?: 'muscle'][]
> = {
  [BENCH]: [
    [
      'flat-dumbbell-bench-press',
      'Flat Dumbbell Bench Press',
      'Dumbbells + Flat Bench',
      ['Chest', 'Triceps'],
    ],
    ['machine-chest-press', 'Machine Chest Press', 'Chest Press Machine', ['Chest']],
    [
      'smith-machine-bench-press',
      'Smith Machine Bench Press',
      'Smith Machine + Flat Bench',
      ['Chest', 'Front-Delts'],
    ],
    ['dumbbell-fly', 'Dumbbell Fly', 'Dumbbells + Flat Bench', ['Chest'], 'muscle'],
  ],
  'standing-barbell-overhead-press': [
    [
      'seated-dumbbell-shoulder-press',
      'Seated Dumbbell Shoulder Press',
      'Dumbbells + Adjustable Bench',
      ['Front-Delts'],
    ],
    ['machine-shoulder-press', 'Machine Shoulder Press', 'Shoulder Press Machine', ['Front-Delts']],
  ],
  'incline-dumbbell-bench-press': [
    [
      'incline-barbell-bench-press',
      'Incline Barbell Bench Press',
      'Barbell + Adjustable Bench',
      ['Chest'],
    ],
  ],
  [PUSH_UP]: [['knee-push-up', 'Knee Push-up', '', ['Chest']]],
  [PLANK]: [],
  [SQUAT]: [
    ['front-squat', 'Barbell Front Squat', 'Barbell + Squat Rack', ['Quads']],
    ['leg-press', 'Leg Press', 'Leg Press Machine', ['Quads', 'Glutes']],
  ],
  'barbell-romanian-deadlift': [
    ['dumbbell-romanian-deadlift', 'Dumbbell Romanian Deadlift', 'Dumbbells', ['Hamstrings']],
  ],
  'bent-over-barbell-row': [
    [
      'chest-supported-dumbbell-row',
      'Chest-Supported Dumbbell Row',
      'Dumbbells + Adjustable Bench',
      ['Back'],
    ],
    ['seated-cable-row', 'Seated Cable Row', 'Cable Station', ['Back']],
  ],
}

/**
 * Every exercise carries its slot (`day_index`, `slot_index`) and the alternatives the coach stored, each a full
 * exercise of the same slot with the unchanged sets, reps and rest: what a block saved by this version holds.
 */
const withSlots = (block: Schedule): Schedule => ({
  ...block,
  days: block.days.map((day, dayIndex) => ({
    ...day,
    exercises: day.exercises.map((ex, slotIndex) => {
      const slot = { day_index: dayIndex, slot_index: slotIndex }
      const options = (SWAP_OPTIONS[ex.id ?? ''] ?? []).map(
        ([id, name, machine, muscles, match]): Exercise => {
          const { swapOptions: _none, ...base } = ex
          return {
            ...base,
            ...slot,
            id,
            name,
            muscle_groups: muscles,
            match: match ?? 'movement',
            ...(machine ? { machine } : {}),
          }
        },
      )
      return { ...ex, ...slot, swapOptions: options }
    }),
  })),
})

// ---------- history ----------

export interface SessionDb {
  id: number
  workout: string
  day: string
  duration_seconds: number
  logged_at: string
  effort: number | null
  user_id: string
  exercise_end_at: string | null
  started_at: string | null
  block_id: number | null
  exercises_done: string | null
  client_id: string
}

export interface SetDb {
  exercise_key: string
  session_id: number
  set_index: number
  weight_kg: number
  reps: number | null
  seconds: number | null
  rpe: number | null
}

interface PlannedSession {
  daysAgo: number
  workout: string
  blockId: number | null
}

/** Sessions and sets for a plan of workouts, oldest first; the day cycles through the block's days. */
const build = (
  block: Schedule,
  plan: readonly PlannedSession[],
): { sessions: SessionDb[]; sets: SetDb[] } => {
  const sessions: SessionDb[] = []
  const sets: SetDb[] = []
  const titles = block.days.map((d) => d.title)
  plan.forEach(({ daysAgo, workout, blockId }, i) => {
    const id = i + 1
    // The newest workout is the last day of the cycle, so "Next up" on Today is the first day.
    const dayIdx = (i + 1) % titles.length
    const progress = i / plan.length
    sessions.push({
      id,
      workout,
      // Legacy blocks named their days with the number of the day: "2 - Lower body".
      day: blockId === null ? `${dayIdx + 1} - ${titles[dayIdx]}` : (titles[dayIdx] as string),
      duration_seconds: 2700 + (i % 5) * 300,
      logged_at: isoAt(daysAgo, 18),
      effort: i % 4 === 0 ? null : 2 + (i % 4),
      user_id: E2E_USER.id,
      exercise_end_at: null,
      started_at: isoAt(daysAgo, 17),
      block_id: blockId,
      exercises_done: null,
      client_id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    })
    const day = block.days[dayIdx]
    for (const ex of day?.exercises ?? []) {
      const key = ex.id as string
      for (let s = 0; s < (ex.sets ?? 3); s += 1) {
        const load =
          ex.logging === 'weight_reps'
            ? Math.round((40 + progress * 30 + (key === SQUAT ? 30 : 0)) / 2.5) * 2.5
            : 0
        sets.push({
          exercise_key: key,
          session_id: id,
          set_index: s,
          weight_kg: load,
          reps: ex.logging === 'time' ? null : (ex.rep_max ?? 8) - (s === 2 ? 1 : 0),
          seconds: ex.logging === 'time' ? 25 + Math.round(progress * 20) : null,
          rpe: null,
        })
      }
    }
  })
  return { sessions, sets }
}

/** 55 workouts over four blocks (Workout 3 and 2 carry a block_id; Workout 1 and the legacy Starter plan do not; about four a week, ending yesterday), with sets for the main lifts. */
const history = (block: Schedule): { sessions: SessionDb[]; sets: SetDb[] } => {
  // 55 workouts, newest yesterday; step back 2, 2 and 1 days (about four a week).
  const ago: number[] = []
  let cursor = 1
  for (let i = 0; i < 55; i += 1) {
    ago.push(cursor)
    cursor += i % 3 === 2 ? 1 : 2
  }
  ago.reverse()
  // The active block began 10 days ago; the two before it are 28 days each; the oldest is a legacy plan.
  return build(
    block,
    ago.map((daysAgo): PlannedSession => {
      if (daysAgo <= 10) return { daysAgo, workout: 'Workout 3', blockId: 3 }
      if (daysAgo <= 38) return { daysAgo, workout: 'Workout 2', blockId: 2 }
      if (daysAgo <= 66) return { daysAgo, workout: 'Workout 1', blockId: null }
      return { daysAgo, workout: 'Starter plan', blockId: null }
    }),
  )
}

/**
 * A long history shaped like the owner's real one: 12 blocks (Workout 14 current, then 13 down to 3). Block 13
 * has 12 workouts like the current one (a 4-week block); block 9 was paused (the same title, a gap of 22 days) and has no block_id, like every block
 * before 11. 66 workouts over about 18 months.
 */
const longHistory = (block: Schedule): { sessions: SessionDb[]; sets: SetDb[] } => {
  const plan: PlannedSession[] = []
  const add = (workout: string, blockId: number | null, daysAgo: number[]): void => {
    for (const d of daysAgo) plan.push({ daysAgo: d, workout, blockId })
  }
  add('Workout 14', 14, [24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2])
  add('Workout 13', 13, [70, 68, 66, 64, 62, 60, 58, 56, 54, 52, 50, 48])
  for (let n = 12; n >= 3; n -= 1) {
    const base = 100 + (12 - n) * 50
    add(
      `Workout ${n}`,
      n >= 11 ? n : null,
      n === 9
        ? [base, base + 2, base + 4, base + 26, base + 28]
        : [base, base + 3, base + 6, base + 9, base + 12],
    )
  }
  plan.sort((a, b) => b.daysAgo - a.daysAgo)
  return build(block, plan)
}

// ---------- guidance ----------

const GUIDANCE_VERSION = 'e2e-1'

const guidanceFor = (name: string): Guidance => ({
  status: 'reviewed',
  reviewed_by: 'Coach',
  reviewed_at: '2026-01-10',
  summary: `${name} trains the main muscles of the movement with a controlled tempo.`,
  setup: [
    'Set the load and check the bar or the handles are secure.',
    'Plant your feet and brace your trunk.',
  ],
  steps: [
    'Lower under control for two seconds.',
    'Pause briefly.',
    'Drive back up without losing position.',
  ],
  mistakes: ['Rushing the lowering phase.', 'Letting the lower back arch.'],
  breathing: 'Breathe in on the way down and out on the way up.',
  safety: 'Stop if you feel sharp pain. Use a spotter or the safety bars for heavy sets.',
  find_it: 'Free weights area: a bench and a barbell.',
  search_terms: [name.toLowerCase()],
  alternatives: [{ id: 'push-up', name: 'Push-up' }],
  // No verified video: the sheet offers the search link ("Search YouTube").
  videos: [],
})

const guidanceRows = (block: Schedule) =>
  block.days
    .flatMap((d) => d.exercises)
    .flatMap((e) => [e, ...(e.swapOptions ?? [])])
    .filter((e) => e.id)
    .map((e) => ({
      exercise_id: e.id as string,
      content_version: GUIDANCE_VERSION,
      content: JSON.stringify(guidanceFor(e.name)),
    }))

// ---------- people ----------

export type PersonaName =
  | 'active'
  | 'no-history'
  | 'long-history'
  | 'unenrolled'
  | 'holding'
  | 'needs-preferences'
  | 'needs-terms'
  | 'old-block'
  | 'legacy'
  | 'legacy-enriched'

/** A `schedule_swaps` row: an open swap has `ended_at` null. */
export interface SwapDb {
  block_id: number
  day_index: number
  slot_index: number
  from_exercise_id: string
  to_exercise_id: string
  created_at: string
  ended_at: string | null
}

/** An `exercise_exclusions` row. */
interface ExclusionDb {
  exercise_id: string
  exercise_name: string
  reason: 'asked' | 'hurts'
  created_at: string
}

/** An `exercise_feedback` row (append-only). */
interface FeedbackDb {
  exercise_id: string
  rating: number
  reasons: string[]
  note: string | null
  created_at: string
}

export interface World {
  enrollment: EnrollmentState
  /** The `preferences` row as the database returns it (JSON lists are text), or null. */
  preferences: Record<string, unknown> | null
  schedule: Schedule | null
  sessions: SessionDb[]
  sets: SetDb[]
  guidance: ReturnType<typeof guidanceRows>
  swaps: SwapDb[]
  exclusions: ExclusionDb[]
  feedback: FeedbackDb[]
  /** Exercise ids of the person's `block_exercises` (any block): the server rates and excludes these too. */
  blockExercises: string[]
  /** `request_new_block` and `block_request_status`: an open request, and how many of the 30-day `limit` are left. */
  blockRequest: { open: boolean; reason: string | null; left: number; limit: number }
}

/** A name the app's generated map does not know: a legacy exercise of this name stays without an id. */
const UNKNOWN_NAME = 'Incline Dumbbell Bench Press with Neutral Grip'

/**
 * The live block as a writer from before ids saved it (the owner's legacy "Workout 27"): names, prescriptions
 * and rest, no `id`, no `block_id`, no slots and no options.
 */
const legacyBlock = (): Schedule => {
  const { block_id: _id, ...block } = activeBlock()
  return {
    ...block,
    days: block.days.map((day) => ({
      ...day,
      exercises: day.exercises.map(({ id: _i, ...ex }) => ex),
    })),
  }
}

/**
 * The same block after the coach enriched it (`coach/run/enrich.ts`): `block_id`, slots, the ids the names
 * map to and the alternatives; the exercise whose name maps to nothing keeps no id and gets no alternative.
 */
const enrichedBlock = (): Schedule => {
  const block = withSlots(activeBlock())
  return {
    ...block,
    days: block.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) => {
        if (ex.name !== UNKNOWN_NAME) return ex
        const { id: _i, ...rest } = ex
        return { ...rest, swapOptions: [] }
      }),
    })),
  }
}

/** The bank ids `block_exercises` holds for the legacy block (every name the bank resolves). */
const legacyBlockIds = (): string[] =>
  activeBlock()
    .days.flatMap((d) => d.exercises)
    .filter((e) => e.name !== UNKNOWN_NAME)
    .map((e) => e.id ?? '')

/** The profile of the person with an active block, as the `preferences` table holds it. */
const preferencesRow = (): Record<string, unknown> => ({
  experience: 'intermediate',
  goal: 'powerbuilding',
  days_min: 4,
  days_max: 4,
  session_minutes: 60,
  equipment_json: JSON.stringify(['barbell', 'dumbbells', 'adjustable_bench', 'squat_rack']),
  avoid_equipment_json: JSON.stringify([]),
  injuries_json: JSON.stringify([]),
  injury_note: null,
  avoid_note: null,
  favourites_note: null,
  remarks: null,
  onboarding_complete: true,
})

export const world = (persona: PersonaName): World => {
  const block = withSlots(activeBlock())
  const base = (): World => ({
    enrollment: { state: 'active', name: 'Sam', termsVersion: TERMS_VERSION },
    preferences: preferencesRow(),
    schedule: block,
    ...history(block),
    guidance: guidanceRows(block),
    swaps: [],
    exclusions: [],
    feedback: [],
    blockExercises: [],
    blockRequest: { open: false, reason: null, left: 2, limit: 2 },
  })
  switch (persona) {
    case 'active':
      return base()
    case 'old-block':
      // Saved before swap options: Feedback still rates and excludes, alternatives are not ready.
      return { ...base(), schedule: activeBlock() }
    case 'legacy':
      // Saved before ids: the app rates by the id each name maps to, which block_exercises holds for the legacy block.
      return { ...base(), schedule: legacyBlock(), blockExercises: legacyBlockIds() }
    case 'legacy-enriched':
      return { ...base(), schedule: enrichedBlock(), blockExercises: legacyBlockIds() }
    case 'long-history': {
      const current: Schedule = {
        ...block,
        title: 'Workout 14',
        block_id: 14,
        from_date: dayOffset(-25),
        to_date: dayOffset(2),
      }
      return { ...base(), schedule: current, ...longHistory(current) }
    }
    case 'no-history':
      return { ...base(), sessions: [], sets: [] }
    case 'unenrolled':
      return {
        ...base(),
        enrollment: { state: 'unknown' },
        preferences: null,
        schedule: null,
        sessions: [],
        sets: [],
      }
    case 'holding':
      return {
        ...base(),
        enrollment: {
          state: 'preferences_holding',
          name: 'Sam',
          termsVersion: TERMS_VERSION,
          holdingSubState: 'waiting',
        },
        schedule: null,
        sessions: [],
        sets: [],
      }
    case 'needs-preferences':
      return {
        ...base(),
        enrollment: { state: 'needs_preferences', name: 'Sam', termsVersion: TERMS_VERSION },
        preferences: null,
        schedule: null,
        sessions: [],
        sets: [],
      }
    case 'needs-terms': {
      const w = world('needs-preferences')
      const { termsVersion: _gone, ...enrollment } = w.enrollment
      return { ...w, enrollment }
    }
  }
}

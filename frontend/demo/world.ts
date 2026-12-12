// The data `npm run demo` starts from: one person, signed in, with a finished profile and the accepted notice, a block
// planned by the coach's deterministic fallback planner (the plan `npm run coach:generate -- --fallback-only --profile
// <name>` prints) and a few workouts of that block already logged. Everything is computed from the date and the
// profile, so every start of the demo is the same. Nothing here reaches the production build.
import { loadCases } from '../../coach/evals/cases.ts'
import { planCase } from '../../coach/evals/generate.ts'
import { contentVersion, guidanceRows } from '../../db/gen-guidance-migration.ts'
import { E2E_USER, type SessionDb, type SetDb, type World } from '../../e2e/support/fixtures.ts'
import { loadBank } from '../../lib/catalog/load.ts'
import { addDays, DAY_MS } from '../../lib/util/days.ts'
import { loadInstance } from '../brand-config.ts'
import { noticeDigest } from '../operator-config.ts'
import { termsVersionFor } from '../src/constants/copy.ts'
import type { Exercise, Schedule } from '../src/types.ts'

/**
 * The version the demo build asks people to accept: Google sign-in is off in the demo (no `VITE_GOOGLE_CLIENT_ID`),
 * and the notice is in the instance's language, as the build reads it.
 */
const INSTANCE = loadInstance(new URL('../../instance/', import.meta.url))
const TERMS_VERSION = termsVersionFor(
  noticeDigest(INSTANCE.operator.facts, false, INSTANCE.language),
)

/** The eval profile (`coach/evals/profiles/`) the demo block is planned for: four gym days. */
const DEMO_PROFILE = 'intermediate-hypertrophy-4d-gym-intensity'

/** The block began on the Monday this many weeks before this week's, so Today, Plan and Progress have something to show. */
const BLOCK_WEEKS_BEFORE = 2
/** The weekdays of a training week (0 Monday): four, as the profile asks, so the past weeks met the plan. */
const TRAINING_WEEKDAYS = [0, 1, 3, 5]
/** The effort of the logged workouts in turn (1 to 5). */
const EFFORTS = [3, 3, 4, 3, 4, 4, 3, 4]
const DAYS_PER_WEEK = 7
/** The load of the first workout of a weight and reps exercise, by its first muscle. */
const START_KG: Record<string, number> = {
  Quads: 60,
  Glutes: 70,
  Hamstrings: 40,
  Chest: 50,
  'Upper-Back': 45,
  Lats: 45,
  Calves: 40,
  'Front-Delts': 16,
  'Side-Delts': 8,
  'Rear-Delts': 10,
  Triceps: 15,
  Biceps: 12,
  Abs: 15,
}
const DEFAULT_START_KG = 20
/** Added every second time an exercise is repeated. */
const STEP_KG = 2.5
const MINUTE_S = 60

/** `YYYY-MM-DD` of `days` before `today`, in the machine's time zone (the browser of the demo runs on it too). */
const localDay = (today: Date, days: number): string => {
  const d = new Date(today)
  d.setDate(d.getDate() - days)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** `days` before `today` at a local hour, as an ISO timestamp. */
const localAt = (today: Date, days: number, hour: number, minute = 0): string => {
  const d = new Date(today)
  d.setDate(d.getDate() - days)
  d.setHours(hour, minute, 0, 0)
  return d.toISOString()
}

/** A plate-like weight: steps of 2.5 kg, or of 1 kg under 20 kg (dumbbells, cables). */
const roundLoad = (kg: number): number =>
  kg < 20 ? Math.round(kg) : Math.round(kg / STEP_KG) * STEP_KG

/** The sets of one exercise the `repeat`-th time it is done (0 the first): a little more each time. */
const setsOf = (ex: Exercise, sessionId: number, repeat: number): SetDb[] => {
  const key = ex.id ?? ex.name
  const repMin = ex.rep_min ?? 8
  const repMax = ex.rep_max ?? repMin
  const muscle = ex.muscle_groups?.[0] ?? ''
  const load = roundLoad((START_KG[muscle] ?? DEFAULT_START_KG) + Math.floor(repeat / 2) * STEP_KG)
  return Array.from({ length: ex.sets ?? 3 }, (_, set): SetDb => {
    // The first set reaches the top of the range, later ones drop a rep each, never below the bottom.
    const reps = Math.max(repMin, repMax - set - (repeat % 2 === 0 ? 1 : 0))
    return {
      exercise_key: key,
      session_id: sessionId,
      // Counted from 1, as the app logs them.
      set_index: set + 1,
      weight_kg: ex.logging === 'weight_reps' ? load : 0,
      reps: ex.logging === 'time' ? null : reps,
      seconds: ex.logging === 'time' ? Math.min(repMax, repMin + repeat * 5) : null,
      rpe: null,
    }
  })
}

/** How many days ago the block began: a Monday, `BLOCK_WEEKS_BEFORE` weeks before this week's. */
const blockStartedDaysAgo = (today: Date): number =>
  ((today.getDay() + 6) % DAYS_PER_WEEK) + BLOCK_WEEKS_BEFORE * DAYS_PER_WEEK

/** The days (as days ago, oldest first) of the workouts logged since the block began, today excluded. */
const workoutDaysAgo = (today: Date): number[] => {
  const start = blockStartedDaysAgo(today)
  return Array.from({ length: BLOCK_WEEKS_BEFORE + 1 }, (_, week) =>
    TRAINING_WEEKDAYS.map((weekday) => start - week * DAYS_PER_WEEK - weekday),
  )
    .flat()
    .filter((daysAgo) => daysAgo > 0)
}

/** The logged workouts of the block: its days in order, every exercise done with every set. */
const history = (block: Schedule, today: Date): { sessions: SessionDb[]; sets: SetDb[] } => {
  const sessions: SessionDb[] = []
  const sets: SetDb[] = []
  const repeats = new Map<string, number>()
  workoutDaysAgo(today).forEach((daysAgo, i) => {
    const id = i + 1
    const day = block.days[i % block.days.length]
    if (!day) return
    const done = day.exercises.map((ex) => ex.id ?? ex.name)
    for (const ex of day.exercises) {
      const key = ex.id ?? ex.name
      const repeat = repeats.get(key) ?? 0
      repeats.set(key, repeat + 1)
      sets.push(...setsOf(ex, id, repeat))
    }
    const minutes = Math.round(day.estimated_minutes ?? 50) + (i % 3) * 4
    sessions.push({
      id,
      workout: block.title,
      day: day.title,
      duration_seconds: minutes * MINUTE_S,
      logged_at: localAt(today, daysAgo, 19, minutes),
      effort: EFFORTS[i % EFFORTS.length] ?? null,
      user_id: E2E_USER.id,
      exercise_end_at: null,
      started_at: localAt(today, daysAgo, 19),
      block_id: block.block_id ?? null,
      exercises_done: JSON.stringify(done),
      client_id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`,
    })
  })
  return { sessions, sets }
}

/** The demo's data as of `today`: the same on every start of the same day. */
export const demoWorld = (today: Date = new Date()): World => {
  const c = loadCases().find((x) => x.name === DEMO_PROFILE)
  if (!c)
    throw new Error(`the demo's eval profile ${DEMO_PROFILE} is missing from coach/evals/profiles/`)
  const planned = planCase(c).generated.schedule
  const fromDate = localDay(today, blockStartedDaysAgo(today))
  const lengthDays = (Date.parse(planned.to_date) - Date.parse(planned.from_date)) / DAY_MS
  const block: Schedule = {
    ...planned,
    from_date: fromDate,
    to_date: addDays(fromDate, lengthDays),
    block_id: c.blockNumber,
    // What a real run stores (coach/run/run.ts `inputsFor`), for Plan's "What the coach used for this block".
    inputs: {
      profile: {
        goal: c.profile.goal,
        experience: c.profile.experience,
        days_min: c.profile.days_min,
        days_max: c.profile.days_max,
        session_minutes: c.profile.session_minutes,
        equipment_count: c.profile.equipment.length,
      },
      adherence: null,
      avg_effort: null,
      planner: 'fallback',
    },
  }
  const rows = guidanceRows(loadBank())
  const version = contentVersion(rows)
  const { profile } = c
  return {
    enrollment: { state: 'active', name: 'Sam', termsVersion: TERMS_VERSION },
    preferences: {
      experience: profile.experience,
      goal: profile.goal,
      days_min: profile.days_min,
      days_max: profile.days_max,
      session_minutes: profile.session_minutes,
      equipment_json: JSON.stringify(profile.equipment),
      avoid_equipment_json: JSON.stringify(profile.avoid_equipment),
      injuries_json: JSON.stringify(profile.injuries),
      injury_note: null,
      avoid_note: null,
      favourites_note: null,
      remarks: null,
      onboarding_complete: true,
    },
    schedule: block,
    ...history(block, today),
    guidance: rows.map((r) => ({ ...r, content_version: version })),
    swaps: [],
    exclusions: [],
    feedback: [],
    blockExercises: [],
    blockRequest: { open: false, reason: null, left: 2, limit: 2 },
  }
}

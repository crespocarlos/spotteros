// The coach's bands and thresholds as the Progress charts draw them. The numbers live in
// `data/coach-bands.json`, read by the coach (`coach/config.ts`) and here; `coach/config.test.ts`
// and `bands.test.ts` keep the two readers equal, so a chart never shows a band the coach does not use.
import coachBands from '../../../data/coach-bands.json' with { type: 'json' }

export interface Band {
  min: number
  max: number
}

type Experience = 'beginner' | 'intermediate' | 'advanced'

/** The muscle groups the weekly volume is judged by, in the order the file lists them. */
export const BAND_GROUPS: readonly string[] = Object.keys(coachBands.volume.groups)

const BASE = coachBands.volume.groups as Record<string, Band>
const GROUP_MUSCLES = coachBands.volume.groupMuscles as Record<string, readonly string[]>
const UNSCALED = new Set<string>(coachBands.volume.unscaledGroups)
const MULTIPLIER = coachBands.volume.experienceMultiplier as Record<Experience, number>

/** Average effort at or above this is "very hard" to the coach; at or below `EFFORT_LOW` is "easy". */
export const EFFORT_HIGH = coachBands.effort.high
export const EFFORT_LOW = coachBands.effort.low
/** How many of the latest ratings the coach averages. */
export const EFFORT_RECENT = coachBands.effort.recentCount

/**
 * Hard sets per week for each group, scaled by experience and goal exactly as the coach does
 * (`bandsFor` in `coach/config.ts`); an unknown profile gets the intermediate bands.
 */
export const bandsFor = (profile: {
  experience: Experience | null
  goal: string | null
}): Record<string, Band> => {
  const multiplier =
    MULTIPLIER[profile.experience ?? 'intermediate'] *
    (profile.goal === 'maintenance' ? coachBands.volume.maintenanceMultiplier : 1)
  const out: Record<string, Band> = {}
  for (const group of BAND_GROUPS) {
    const base = BASE[group] as Band
    out[group] = UNSCALED.has(group)
      ? { ...base }
      : { min: Math.round(base.min * multiplier), max: Math.round(base.max * multiplier) }
  }
  return out
}

/** The banded group a muscle counts towards (`Lats` and `Upper-Back` are `Back`); null for none. */
export const groupOfMuscle = (muscle: string): string | null =>
  BAND_GROUPS.find((g) => GROUP_MUSCLES[g]?.includes(muscle)) ?? null

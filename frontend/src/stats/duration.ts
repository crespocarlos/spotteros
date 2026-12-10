// Workout lengths for averages: a 0 is a timer that never ran, and anything above 6 hours is a
// forgotten timer (the limit is `durations.maxSeconds` in `data/coach-bands.json`). Neither says how long a workout takes, so neither counts (the coach excludes
// zeros the same way).

import coachBands from '../../../data/coach-bands.json' with { type: 'json' }

/** The longest duration that still counts as a workout (`data/coach-bands.json`, shared with the coach). */
const MAX_DURATION_SECONDS = coachBands.durations.maxSeconds

/** A duration that says how long a workout took: more than 0 and at most 6 hours. */
export const isCountedDuration = (seconds: number): boolean =>
  Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_DURATION_SECONDS

export interface DurationStats {
  /** How many durations counted. */
  count: number
  /** How many were left out (0 or above 6 hours). */
  excluded: number
  /** Median in whole minutes; null when nothing counted. */
  medianMinutes: number | null
  /** Mean in whole minutes; null when nothing counted. */
  meanMinutes: number | null
}

export const durationStats = (seconds: readonly number[]): DurationStats => {
  const kept = seconds.filter(isCountedDuration).sort((a, b) => a - b)
  const excluded = seconds.length - kept.length
  if (kept.length === 0) return { count: 0, excluded, medianMinutes: null, meanMinutes: null }
  const mid = Math.floor(kept.length / 2)
  const median =
    kept.length % 2 === 1 ? (kept[mid] ?? 0) : ((kept[mid - 1] ?? 0) + (kept[mid] ?? 0)) / 2
  const mean = kept.reduce((a, b) => a + b, 0) / kept.length
  return {
    count: kept.length,
    excluded,
    medianMinutes: Math.round(median / 60),
    meanMinutes: Math.round(mean / 60),
  }
}

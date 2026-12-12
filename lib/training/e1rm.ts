// The estimated one-rep max, in one place: the app's records and Progress charts (`frontend/src/stats/records.ts`)
// and the coach's best set of a session (`coach/history/sets.ts`) both use it, so they agree.

/** Epley's estimate: `weight × (1 + reps / 30)`, and the weight itself for a single (or fewer reps). */
export const epley = (weightKg: number, reps: number): number => (reps <= 1 ? weightKg : weightKg * (1 + reps / 30));

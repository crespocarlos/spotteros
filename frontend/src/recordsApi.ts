// The best estimated one-rep max of each exercise of a workout, from every workout saved before it (imported
// ones too): what the workout's "PR" marker and the line after Done compare against (`stats/records.ts`). Last
// time's sets (`last_sets`) hold one workout, so this is its own read. A lazy chunk: it calls the database
// through `data.query`, so it shares the session refresh and the one error mapper of data.ts.
import { data, type Result } from './data.ts'
import { bestE1rm, type CountedSet, E1RM_MAX_REPS } from './stats/records.ts'

type Query = typeof data.query

interface Row {
  weight_kg: number | string
  reps: number | string | null
}

/**
 * Rows read per exercise, heaviest first. The read asks only for sets that can count (weight above 0, 1 to
 * `E1RM_MAX_REPS` reps); `bestE1rm` still applies the whole definition. A key with more such sets than this
 * loses its lightest ones, which could only matter if one of them, with more reps, beat the heaviest's estimate.
 */
const ROWS_PER_KEY = 1000

const toCounted = (r: Row): CountedSet => ({
  weight_kg: Number(r.weight_kg),
  reps: r.reps === null ? null : Number(r.reps),
})

export const createRecordsApi = (query: Query) => {
  /**
   * The best of each key (null: no set of it counts yet, so this workout is its baseline), one request per
   * key, together. The first failure is returned.
   */
  const loadBests = async (
    keys: readonly string[],
  ): Promise<Result<Record<string, number | null>>> => {
    const asked = [...new Set(keys.filter((k) => k !== ''))]
    const answers = await Promise.all(
      asked.map((key) =>
        query<Row[]>((c) =>
          c
            .from('session_sets')
            .select('weight_kg, reps')
            .eq('exercise_key', key)
            .gt('weight_kg', 0)
            .gte('reps', 1)
            .lte('reps', E1RM_MAX_REPS)
            .order('weight_kg', { ascending: false })
            .limit(ROWS_PER_KEY),
        ),
      ),
    )
    const out: Record<string, number | null> = {}
    for (const [i, res] of answers.entries()) {
      if (!res.ok) return res
      out[asked[i] ?? ''] = bestE1rm((res.data ?? []).map(toCounted))
    }
    return { ok: true, data: out }
  }

  return { loadBests }
}

export const recordsApi = createRecordsApi(data.query)

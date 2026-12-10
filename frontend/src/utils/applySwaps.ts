import { logger } from '../logger.ts'
import type { Exercise, Schedule } from '../types.ts'

/** An open swap of the current block, as `schedule_swaps` holds it: the slot and the exercise swapped in. */
export interface OpenSwap {
  day_index: number
  slot_index: number
  to_exercise_id: string
}

/**
 * The schedule with each open swap applied: the slot whose `day_index` and `slot_index` match gets the
 * stored option of that id, keeps the slot's indexes and `swapOptions`, and says what it replaced in
 * `swappedFrom`. A swap is ignored when no slot matches or the id is not one of the slot's options.
 * Every slot's final exercise is resolved from all the swaps first (a later row wins for its slot, so
 * read them oldest first), and only then is the day checked for duplicates: a swap whose exercise is
 * on another slot of the final day is ignored and logged, and the check repeats until no duplicate
 * is left. The order of the rows never decides whether a swap shows. Returns the same object when
 * nothing changes.
 */
export const applySwaps = (schedule: Schedule, swaps: readonly OpenSwap[]): Schedule => {
  if (swaps.length === 0) return schedule
  let changed = false
  const days = schedule.days.map((day) => {
    // The final swap of each slot of this day, keyed by the exercise's position on the day.
    const chosen = new Map<number, Exercise>()
    for (const w of swaps) {
      const i = day.exercises.findIndex(
        (e) => e.day_index === w.day_index && e.slot_index === w.slot_index,
      )
      const slot = day.exercises[i]
      const option = slot?.swapOptions?.find((o) => o.id === w.to_exercise_id)
      if (!slot?.id || !option || typeof option.name !== 'string') continue
      const { swapOptions: _options, swappedFrom: _from, ...fields } = option
      chosen.set(i, {
        ...fields,
        day_index: w.day_index,
        slot_index: w.slot_index,
        swapOptions: slot.swapOptions ?? [],
        swappedFrom: { id: slot.id, name: slot.name },
      })
    }
    // Dropping a swap restores the slot's saved exercise, which can duplicate another swap: repeat.
    let dropped = true
    while (dropped) {
      dropped = false
      const final = day.exercises.map((e, i) => chosen.get(i) ?? e)
      for (const [i, swapped] of chosen) {
        if (!final.some((e, j) => j !== i && e.id === swapped.id)) continue
        logger.warn(
          'swap-duplicate',
          `ignored a swap to ${swapped.id}: it is already on day ${swapped.day_index}`,
        )
        chosen.delete(i)
        dropped = true
        break
      }
    }
    if (chosen.size === 0) return day
    changed = true
    return { ...day, exercises: day.exercises.map((e, i) => chosen.get(i) ?? e) }
  })
  return changed ? { ...schedule, days } : schedule
}

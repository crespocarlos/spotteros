// Assumes exercise names within a day are unique (schedules are AI-generated).

import { isRecord } from '../../../lib/util/record.ts'
import type { Exercise } from '../types'
import { buildExerciseKey } from './buildExerciseKey'
import { readJson } from './storage'

export const readExerciseTimestamps = (
  storageKey: string,
  dayIdx: number,
  exercises: Exercise[],
): Record<string, string> => {
  const result: Record<string, string> = {}
  const saved = readJson(storageKey, isRecord) ?? {}
  exercises.forEach((exercise, idx) => {
    const value = saved[buildExerciseKey(dayIdx, idx)]
    if (typeof value !== 'string') return
    // Reject non-dates: pre-migration values stored 'true'; guard against any non-ISO string
    if (Number.isNaN(Date.parse(value))) return
    result[exercise.name] = value
  })
  return result
}

/** The positions of the exercises that were completed (a stored time that is a real date). */
export const readDoneIndexes = (
  storageKey: string,
  dayIdx: number,
  exercises: Exercise[],
): number[] => {
  const saved = readJson(storageKey, isRecord) ?? {}
  return exercises.flatMap((_, idx) => {
    const value = saved[buildExerciseKey(dayIdx, idx)]
    return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? [idx] : []
  })
}

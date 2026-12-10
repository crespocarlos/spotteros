// Small pure helpers of the guidance sheet.
import type { Exercise, Guidance } from '../types.ts'

/** "Front-Delts" -> "front delts". */
const muscleLabel = (muscle: string): string => muscle.replaceAll('-', ' ').toLowerCase()

/** Whether the draft note shows: only while a person has not reviewed the text. */
export const isDraft = (g: Guidance | undefined): boolean => g !== undefined && g.status === 'draft'

/** Primary and secondary muscles of the exercise (from the block), each list possibly empty. */
export const musclesOf = (e: Exercise): { primary: string[]; secondary: string[] } => ({
  primary: (e.muscle_groups ?? []).map(muscleLabel),
  secondary: (e.secondary_muscles ?? []).map(muscleLabel),
})

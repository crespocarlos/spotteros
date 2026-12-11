import * as plan from '../i18n/en/plan.ts'

/**
 * What a person sees for a block's name. The stored title (`Workout 7`) is also the storage key and
 * the `workout` of every logged session, so it cannot change; on screen it is "Block 7", because a
 * "workout" is one training day. The stored title is data: its English pattern is matched in every language.
 */
export const blockLabel = (title: string): string => {
  const match = /^Workout (\d+)$/.exec(title.trim())
  return match?.[1] ? plan.blockLabel(match[1]) : title
}

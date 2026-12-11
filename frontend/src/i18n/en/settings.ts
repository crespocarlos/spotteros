// The Settings sheet (part of the entry): its rows, the glossary and the version line.
// One export per message: `import * as settings` lets the bundler shorten every name (docs/i18n.md).

export const loading = 'Loading…'
export const preferences = 'Preferences'
export const excluded = 'Excluded exercises'
export const privacy = 'Privacy'
export const admin = 'Admin'
export const exportData = 'Export my data'
export const importWorkouts = 'Import workouts'
export const help = 'Help and glossary'
export const signOut = 'Sign out'
export const deleteAccount = 'Delete my account'
export const version = (version: string) => `Version ${version}`

/** One term per concept, the same words the screens use (docs/ux/glossary.md). Data: drawn as a list. */
export const glossary: [term: string, meaning: string][] = [
  [
    'Block',
    'Your workouts for a few weeks, ending in a lighter week. A new block is made when it ends.',
  ],
  ['Workout', 'One training day of the block: a list of exercises you do in one visit.'],
  ['Exercise', 'One movement in a workout, such as a squat or a row.'],
  ['Set', 'A group of repetitions done without a break.'],
  ['Sets × reps', '"3 × 8" means 3 sets of 8 repetitions each.'],
  ['Effort', 'How hard a workout felt, from 1 (easy) to 5 (max). It shapes your next block.'],
  ['Rest', 'The pause between sets. The timer starts when you complete an exercise.'],
]

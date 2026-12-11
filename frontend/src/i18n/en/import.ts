// "Import workouts" from a Strong or Hevy export (`ImportHistory`, a lazy chunk, with its parser and its calls).
// Not here: the titles an import stores on its workouts (`IMPORT_BLOCK_TITLE`, utils/importCsv.ts), which are data.
// One export per message: `import * as importHistory` lets the bundler shorten every name (docs/i18n.md).
import { formatNumber, plural } from '../format.ts'

/** "1 workout", "1,200 workouts". */
const count = (n: number, one: string, other: string): string =>
  plural(n, { one: `${formatNumber(n)} ${one}`, other: `${formatNumber(n)} ${other}` })
const workouts = (n: number): string => count(n, 'workout', 'workouts')
const sets = (n: number): string => count(n, 'set', 'sets')

export const title = 'Import workouts'
export const intro =
  'Add your past workouts from a Strong or Hevy export (a CSV file of at most 5 MB). They show in your history and progress, and your coach reads them. Exercises the app does not know are left out.'
export const fileLabel = 'CSV file'
export const unitLabel = 'Weights in this file are in'
export const unitHint =
  'This file does not record its unit: Strong writes weights in the unit the app was set to. Choose it before you import.'
export const chooseUnit = 'Choose a unit'
export const kilograms = 'Kilograms (kg)'
export const pounds = 'Pounds (lb)'
export const importing = 'Importing…'
export const importButton = (n: number) => `Import ${workouts(n)}`
export const close = 'Close'
export const cancel = 'Cancel'
export const tooLarge = 'This file is larger than 5 MB. Export a shorter date range and try again.'
export const unreadable = 'Could not read this file. Choose the CSV file again.'

/** The parser's answers (utils/importCsv.ts). */
export const unknownHeader =
  'This file is not a Strong or Hevy export. Export your workouts as CSV from Strong or Hevy and choose that file.'
export const emptyFile = 'This file has no workouts in it.'

/** The server's refusal (importApi.ts). */
export const tooMany =
  'You have imported as many workouts as the app keeps (5,000). Nothing more can be added.'
export const refused = 'The import was refused.'
export const addedBeforeRefusal = (added: number) =>
  ` ${workouts(added)} from this file were added.`
export const notFinished = (added: number) =>
  `Could not finish the import${added > 0 ? ` (${workouts(added)} added)` : ''}. Check your connection and import the same file again: workouts already added are not added twice.`
export const added = (created: number, existing: number) =>
  `Added ${workouts(created)}.${
    existing > 0
      ? plural(existing, {
          one: ` ${workouts(existing)} from this file was already there.`,
          other: ` ${workouts(existing)} from this file were already there.`,
        })
      : ''
  }`

export const summaryToImport = (workoutCount: number, setCount: number) =>
  `${workouts(workoutCount)}, ${sets(setCount)} to import.`
/** `names` are the first few unrecognised exercises as written in the file; `more` is how many others. */
export const summaryUnmatched = (
  exercises: number,
  setCount: number,
  names: string[],
  more: number,
) =>
  `${count(exercises, 'exercise', 'exercises')} not recognised, so their ${sets(setCount)} will be left out: ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}.`
export const noName = '(no name)'
export const summaryWarmups = (n: number) => `${count(n, 'warm-up set', 'warm-up sets')} left out.`
export const summaryOtherSkipped = (n: number) =>
  `${count(n, 'row', 'rows')} left out: no reps or time, a value out of range, or a date that could not be read.`

export const removeAsk = (source: string) =>
  `Remove every workout imported from ${source}, with its sets? Workouts you logged in the app stay. You can import the file again afterwards.`
export const removeButton = (source: string) => `Remove workouts imported from ${source}`
export const removing = 'Removing…'
export const removeFailed = 'Could not remove the workouts. Check your connection and try again.'
export const removeDone = (n: number) => `Removed ${workouts(n)}.`

// The dictionaries of every language the build accepts (`LANGUAGES`, frontend/brand-config.ts).
// - Typecheck: parity with English is checked where each translation lives. Every non-English area file ends with
//   a `ParityCheck` line (i18n/types.ts), so `npm run typecheck` reports a missing message, an extra one, one with
//   other parameters (types or count), or an `as const` list of another length at that line. The types below show
//   that `ParityCheck` refuses each of them, with English alone.
// - At run time: each language has every area file of English, each translated file carries its `ParityCheck` line,
//   no message is empty, every function message returns text, and no file writes the product name.
// A new language adds its code to `LANGUAGES`; nothing here changes.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { LANGUAGES } from '../../brand-config.ts'
import { DEFAULT_OPERATOR } from '../operatorFacts.ts'
import type * as account from './en/account.ts'
import type * as app from './en/app.ts'
import type { ParityCheck } from './types.ts'

type App = typeof app
type Account = typeof account
/** `T` with the message `K` replaced by `V`. */
type With<T, K extends keyof T, V> = Omit<T, K> & { [P in K]: V }
type ElevenMonths = readonly [
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
  string,
]

// `ParityCheck` itself: a translation that leaves a message out, adds one, changes a signature or the length of a
// list does not compile. The first is the control: a copy of English compiles. Exported, so an unused type cannot
// be the error each `@ts-expect-error` meets.
export type CopyPasses = ParityCheck<App, App>
// @ts-expect-error a missing message
export type MissingFails = ParityCheck<Account, Omit<Account, 'termsTitle'>>
// @ts-expect-error an extra message
export type ExtraFails = ParityCheck<Account, Account & { extra: string }>
// @ts-expect-error a message with other parameter types
export type OtherTypesFail = ParityCheck<App, With<App, 'daysAgo', (days: string) => string>>
// @ts-expect-error a message that drops a parameter
export type FewerFails = ParityCheck<App, With<App, 'monthDay', (month: string) => string>>
// @ts-expect-error a list with eleven months
export type ShortListFails = ParityCheck<App, With<App, 'months', ElevenMonths>>

const DIR = new URL('./', import.meta.url)
// The template's default name (brand.ts), which a dictionary must never write.
const PRODUCT_NAME = /\bSpotter\b/

// Arguments for a function message whose parameters are not numbers or plain text, or whose text is empty on
// purpose for some values. Every other function is called with each parameter 1, then each 2, so both plural
// forms of English are taken. Keyed by `<area file>.<message>`.
const SAMPLE_ARGS: Readonly<Record<string, readonly unknown[][]>> = {
  'account.sections': [
    [DEFAULT_OPERATOR, true],
    [
      { ...DEFAULT_OPERATOR, mailProvider: 'Mail', backups: { enabled: false, retentionDays: 1 } },
      false,
    ],
  ],
  'account.deletionRetention': [[DEFAULT_OPERATOR]],
  'account.blockRequestRefused': [
    ['limit_reached', 1],
    ['limit_reached', 2],
    ['no_block', 1],
    ['invalid', 1],
  ],
  // '' on purpose for a first week of 1: no sentence.
  'app.weeksBuild': [[2], [3]],
  'app.weeksLighter': [
    ['Week 1 builds up.', [4]],
    ['', [3, 4]],
  ],
  'progress.monthDays': [
    ['June', []],
    ['June', [3]],
    ['June', [3, 9]],
  ],
  'progress.hardSetsBelow': [
    [['Back'], 1, 'this week'],
    [['Back', 'Legs', 'Chest'], 3, 'this week'],
  ],
  'progress.hardSetsSummary': [
    ['this week', ['Back 4'], 0],
    ['this week', ['Back 4', 'Legs 2'], 2],
  ],
  'progress.blockAriaLabel': [
    ['Block 1', 'Jun 1 – Jun 28', true, ['3 of 4 workouts', 'no effort rated'], true],
    ['Block 1', null, false, ['3 of 4 workouts'], false],
  ],
  'account.summaryUnmatched': [
    [1, 1, ['Row'], 0],
    [2, 2, ['Row', 'Curl'], 1],
  ],
}

const areaFiles = (language: string): string[] =>
  readdirSync(new URL(`${language}/`, DIR))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => name.replace(/\.ts$/, ''))
    .sort()

/** The lines a translated area file needs so that `tsc` checks it against English (docs/i18n.md). */
const parityLines = (area: string): string[] => [
  `import type * as en from '../en/${area}.ts'`,
  `import type * as self from './${area}.ts'`,
  'export type Parity = ParityCheck<typeof en, typeof self>',
]

/** Every problem in `value`, named by its path: an empty text, a function that throws or returns no text. */
function problems(value: unknown, path: string): string[] {
  if (typeof value === 'string') return value.trim() === '' ? [`${path} is empty`] : []
  if (typeof value === 'function') {
    const samples =
      SAMPLE_ARGS[path] ?? [1, 2].map((n) => Array.from({ length: value.length }, () => n))
    return samples.flatMap((args) => {
      try {
        const out: unknown = value(...args)
        if (out === undefined) return [`${path}(${args.join(', ')}) returned nothing`]
        return problems(out, `${path}(${args.join(', ')})`)
      } catch (error) {
        return [`${path} threw: ${(error as Error).message}`]
      }
    })
  }
  if (Array.isArray(value)) return value.flatMap((item, i) => problems(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, item]) => problems(item, `${path}.${key}`))
  }
  return [`${path} is not text`]
}

for (const language of LANGUAGES) {
  test(`${language}: every area, every message has text, and no file names the product`, async () => {
    assert.deepEqual(areaFiles(language), areaFiles('en'), 'one file per area, as in en/')
    for (const area of areaFiles(language)) {
      const file = `${language}/${area}.ts`
      const source = readFileSync(new URL(file, DIR), 'utf8')
      if (language !== 'en') {
        for (const line of parityLines(area)) {
          assert.ok(source.includes(line), `${file} needs \`${line}\` (docs/i18n.md)`)
        }
      }
      const messages: unknown = await import(new URL(file, DIR).href)
      assert.deepEqual(problems(messages, area), [], file)
      assert.doesNotMatch(source, PRODUCT_NAME, `${file} writes the product name: use brand.name`)
    }
  })
}

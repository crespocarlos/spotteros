// The dictionaries of every language the build accepts (`LANGUAGES`, frontend/brand-config.ts).
// - Typecheck (`npm run typecheck` compiles this file): `DICTIONARIES` has one entry per language with every area,
//   and `area(EN.x, translation)` refuses a missing message, an extra one, one with other parameters (types or
//   count), or an `as const` list of another length.
// - At run time: each language has the same area files as English, no message is empty, every function message
//   returns text, and no file writes the product name (it comes from `brand.name`).
// A new language adds its entry to `DICTIONARIES` and its code to `LANGUAGES`; nothing else here changes.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import type { LANGUAGES } from '../../brand-config.ts'
import { DEFAULT_OPERATOR } from '../operatorFacts.ts'
import * as account from './en/account.ts'
import * as admin from './en/admin.ts'
import * as app from './en/app.ts'
import * as auth from './en/auth.ts'
import * as blockRequest from './en/blockRequest.ts'
import * as coachNote from './en/coachNote.ts'
import * as common from './en/common.ts'
import * as crash from './en/crash.ts'
import * as exerciseOptions from './en/exerciseOptions.ts'
import * as guidance from './en/guidance.ts'
import * as importHistory from './en/import.ts'
import * as invite from './en/invite.ts'
import * as inviteFirst from './en/inviteFirst.ts'
import * as onboarding from './en/onboarding.ts'
import * as plan from './en/plan.ts'
import * as planOverdue from './en/planOverdue.ts'
import * as privacy from './en/privacy.ts'
import * as progress from './en/progress.ts'
import * as sets from './en/sets.ts'
import * as settings from './en/settings.ts'
import * as terms from './en/terms.ts'
import * as weightUnit from './en/weightUnit.ts'
import * as workout from './en/workout.ts'
import type { Messages, SameArity } from './types.ts'

/** English, by area file name. */
const EN = {
  account,
  admin,
  app,
  auth,
  blockRequest,
  coachNote,
  common,
  crash,
  exerciseOptions,
  guidance,
  import: importHistory,
  invite,
  inviteFirst,
  onboarding,
  plan,
  planOverdue,
  privacy,
  progress,
  sets,
  settings,
  terms,
  weightUnit,
  workout,
}

type Language = (typeof LANGUAGES)[number]
type Dictionary = { [Area in keyof typeof EN]: Messages<(typeof EN)[Area]> }

/**
 * One area of another language, checked against English: it compiles only with every English message, each with
 * the same parameters (count and types), each `as const` list with the same length, and nothing else.
 * For `import * as ptAuth from './pt-BR/auth.ts'`: `auth: area(EN.auth, ptAuth)`.
 */
const area = <E, T extends Messages<E>>(
  _english: E,
  translation: T & SameArity<E, T> & { [K in Exclude<keyof T, keyof E>]: never },
): T => translation

/** Every language of `LANGUAGES`, each with every area: a language or an area left out does not compile. */
const DICTIONARIES: { [L in Language]: Dictionary } = { en: EN }

// `area` itself: a translation that leaves a message out, adds one, changes a signature or the length of a list
// does not compile. The first call is the control: a copy of English compiles.
area(EN.common, { ...common })
const { label: _label, ...missingOne } = terms
// @ts-expect-error a missing message
area(EN.terms, missingOne)
// @ts-expect-error an extra message
area(EN.terms, { ...terms, extra: 'x' })
// @ts-expect-error a message with other parameter types
area(EN.common, { ...common, daysAgo: (days: string) => days })
// @ts-expect-error a message that drops a parameter
area(EN.common, { ...common, monthDay: (month: string) => month })
const elevenMonths = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
] as const
// @ts-expect-error a list with eleven months
area(EN.common, { ...common, months: elevenMonths })

const DIR = new URL('./', import.meta.url)
// The template's default name (brand.ts), which a dictionary must never write.
const PRODUCT_NAME = /\bSpotter\b/

// Arguments for a function message whose parameters are not numbers or plain text, or whose text is empty on
// purpose for some values. Every other function is called with each parameter 1, then each 2, so both plural
// forms of English are taken. Keyed by `<area file>.<message>`.
const SAMPLE_ARGS: Readonly<Record<string, readonly unknown[][]>> = {
  'privacy.sections': [
    [DEFAULT_OPERATOR, true],
    [
      { ...DEFAULT_OPERATOR, mailProvider: 'Mail', backups: { enabled: false, retentionDays: 1 } },
      false,
    ],
  ],
  'privacy.deletionRetention': [[DEFAULT_OPERATOR]],
  'blockRequest.refused': [
    ['limit_reached', 1],
    ['limit_reached', 2],
    ['no_block', 1],
    ['invalid', 1],
  ],
  // '' on purpose for a first week of 1: no sentence.
  'plan.weeksBuild': [[2], [3]],
  'plan.weeksLighter': [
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
  'import.summaryUnmatched': [
    [1, 1, ['Row'], 0],
    [2, 2, ['Row', 'Curl'], 1],
  ],
}

const areaFiles = (language: string): string[] =>
  readdirSync(new URL(`${language}/`, DIR))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => name.replace(/\.ts$/, ''))
    .sort()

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

for (const [language, dictionary] of Object.entries(DICTIONARIES)) {
  test(`${language}: every area, every message has text, and no file names the product`, () => {
    assert.deepEqual(areaFiles(language), areaFiles('en'), 'one file per area, as in en/')
    assert.deepEqual(
      Object.keys(dictionary).sort(),
      areaFiles('en'),
      'DICTIONARIES lists every area',
    )
    for (const [name, messages] of Object.entries(dictionary)) {
      assert.deepEqual(problems(messages, name), [], `${language}/${name}.ts`)
      const source = readFileSync(new URL(`${language}/${name}.ts`, DIR), 'utf8')
      assert.doesNotMatch(
        source,
        PRODUCT_NAME,
        `${language}/${name}.ts writes the product name: use brand.name`,
      )
    }
  })
}

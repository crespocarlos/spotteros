import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  buildInstanceConfig,
  LANGUAGES,
  loadBrand,
  loadInstance,
  loadOperator,
  parseBrand,
  savedSections,
} from '../brand-config.ts'
import { factsDigest, noticeDigest, printedFacts } from '../operator-config.ts'
import {
  applyTheme,
  contrast,
  DEFAULT_ACCENT,
  DEFAULT_APP_BG,
  MIN_ON_ACCENT,
  MUTED_TEXT,
  mix,
  parseTheme,
} from '../theme-config.ts'
import { termsOutdated, termsVersionFor } from './constants/copy.ts'
import { DEFAULT_OPERATOR } from './operatorFacts.ts'

const dir = (files: Record<string, string>): URL => {
  const path = mkdtempSync(join(tmpdir(), 'brand-'))
  for (const [name, text] of Object.entries(files)) writeFileSync(join(path, name), text)
  return pathToFileURL(`${path}/`)
}

test('the template ships a valid example, and it is the default name', () => {
  // The example file itself, not the folder: a deployment's own spotter.config.json would win there.
  const example = new URL('../../instance/spotter.config.example.json', import.meta.url)
  assert.deepEqual(parseBrand(JSON.parse(readFileSync(example, 'utf8'))), {
    name: 'Spotter',
    shortName: 'Spotter',
  })
})

test('the deployment file wins over the example', () => {
  const own = JSON.stringify({ brand: { name: ' Iron Den ', shortName: 'Den' } })
  const example = JSON.stringify({ brand: { name: 'Spotter', shortName: 'Spotter' } })
  const brand = loadBrand(
    dir({ 'spotter.config.json': own, 'spotter.config.example.json': example }),
  )
  assert.deepEqual(brand, { name: 'Iron Den', shortName: 'Den' })
})

test('a bad file stops the build with a message that names the field', () => {
  const bad: [unknown, RegExp][] = [
    [{ brand: { shortName: 'x' } }, /brand\.name must be a non-empty string/],
    [{ brand: { name: 'x', shortName: 'a'.repeat(13) } }, /brand\.shortName is longer than 12/],
    [{ brand: { name: 'a<b', shortName: 'x' } }, /brand\.name must not contain/],
    [{ brand: { name: 'x', shortName: 'x', color: 'red' } }, /unknown key "brand\.color"/],
    [{ brand: { name: 'x', shortName: 'x' }, thme: {} }, /unknown key "thme"/],
    [[], /JSON object/],
  ]
  for (const [raw, message] of bad) assert.throws(() => parseBrand(raw), message)
  assert.throws(() => loadBrand(dir({ 'spotter.config.example.json': '{' })), /cannot read/)
})

test('the terms version carries a digest of the operator facts that differ from the template, and only of those', () => {
  const brand = { name: 'x', shortName: 'x' }
  const load = (operator?: unknown) =>
    loadOperator(dir({ 'spotter.config.example.json': JSON.stringify({ brand, operator }) }))
  // The digest of a build with Google sign-in on, the template's default.
  const digest = (operator?: unknown) => noticeDigest(load(operator).facts, true, 'en')
  assert.equal(digest(), '', "no operator object: the template's facts and its plain version")
  assert.equal(digest({ mailProvider: '', hosting: ' Netlify ' }), '', 'keys equal to the defaults')

  const own = load({ model: { company: 'Mistral AI' }, backups: { enabled: false } })
  const ownDigest = noticeDigest(own.facts, true, 'en')
  assert.match(ownDigest, /^[0-9a-f]{8}$/)
  assert.deepEqual(
    own.facts.model,
    { company: 'Mistral AI', product: '' },
    "the template's product name does not follow another company",
  )
  assert.equal(
    digest({ backups: { enabled: false }, model: { product: '', company: 'Mistral AI' } }),
    ownDigest,
    'key order and a spelled-out default do not matter',
  )
  assert.equal(
    digest({ model: { company: 'Mistral AI' }, backups: { enabled: false, retentionDays: 7 } }),
    ownDigest,
    'retention days are not printed without a backup',
  )
  assert.notEqual(digest({ model: { company: 'Mistral AI' } }), ownDigest, 'a printed fact')
  assert.notEqual(digest({ backups: { retentionDays: 7 } }), '', 'printed with the backup on')

  // A key the template adds later arrives with the same default in every deployment.
  const printed = printedFacts(own.facts)
  const defaults = printedFacts(DEFAULT_OPERATOR)
  assert.equal(factsDigest(printed, defaults), ownDigest)
  assert.equal(
    factsDigest({ ...printed, region: 'EU' }, { ...defaults, region: 'EU' }),
    ownDigest,
    'a new defaulted key changes no digest',
  )
  assert.notEqual(
    factsDigest({ ...printed, region: 'US' }, { ...defaults, region: 'EU' }),
    ownDigest,
  )

  // A build without Google sign-in prints a notice without Google: its own digest.
  assert.match(noticeDigest(DEFAULT_OPERATOR, false, 'en'), /^[0-9a-f]{8}$/)
  assert.notEqual(noticeDigest(own.facts, false, 'en'), ownDigest)

  const bad: [unknown, RegExp][] = [
    [{ model: { company: '' } }, /operator\.model\.company must be a non-empty string/],
    [{ model: { name: 'x' } }, /unknown key "operator\.model\.name"/],
    [{ backups: { enabled: 'no' } }, /operator\.backups\.enabled must be true or false/],
    [{ backups: { retentionDays: 0 } }, /operator\.backups\.retentionDays must be a whole number/],
    [{ description: 'An app.' }, /must not end with a full stop/],
    [{ noticeVersion: '2027-03' }, /unknown key "operator\.noticeVersion"/],
  ]
  for (const [raw, message] of bad) assert.throws(() => load(raw), message)
})

test('the language is checked against LANGUAGES and enters the digest only when it is not English', () => {
  const brand = { name: 'x', shortName: 'x' }
  const instance = (language?: unknown) =>
    loadInstance(dir({ 'spotter.config.example.json': JSON.stringify({ brand, language }) }))
  assert.equal(instance().language, 'en', 'absent is English')
  assert.throws(() => instance('fr'), /language must be one of en/)
  const schema = JSON.parse(
    readFileSync(new URL('../../instance/spotter.config.schema.json', import.meta.url), 'utf8'),
  )
  assert.deepEqual(schema.properties.language.enum, LANGUAGES, "the schema's list is LANGUAGES")
  // `npm run setup` rewrites the file around a new brand: the saved language stays.
  const saved = savedSections(JSON.stringify({ brand, language: 'en' }), 'x.json')
  assert.equal(buildInstanceConfig(brand, saved).language, 'en')

  assert.equal(noticeDigest(DEFAULT_OPERATOR, true, 'en'), '', 'an English build keeps its version')
  assert.match(noticeDigest(DEFAULT_OPERATOR, true, 'pt-BR'), /^[0-9a-f]{8}$/)
})

test('the gate asks again when the facts of the build differ from the ones a person accepted, and never goes back a month', () => {
  const template = termsVersionFor('')
  const own = termsVersionFor('0a1b2c3d')
  assert.equal(own, `${template}.0a1b2c3d`)
  assert.equal(termsOutdated(undefined, template), true, 'nothing accepted yet')
  assert.equal(termsOutdated(template, template), false)
  assert.equal(termsOutdated(template, own), true, 'the template version, then a changed fact')
  assert.equal(termsOutdated(own, own), false)
  assert.equal(termsOutdated(own, termsVersionFor('ffffffff')), true, 'whatever the digest order')
  assert.equal(termsOutdated(own, template), true, 'back to the template facts')
  assert.equal(termsOutdated('2020-01.0a1b2c3d', template), true, 'an earlier month')
  assert.equal(termsOutdated('2999-01', own), false, 'a later month: a stale build does not ask')
})

test('a theme replaces only the tokens it names, derives the hover and pressed shades, and is built into the CSS', () => {
  const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
  assert.equal(applyTheme(css, parseTheme(undefined)), css, 'no theme, no change')
  const themed = applyTheme(css, parseTheme({ accent: '#0F766E', appBg: '#0A0F0E' }))
  assert.match(themed, /--color-accent:\s*#0f766e;/)
  assert.match(themed, /--color-app-bg:\s*#0a0f0e;/)
  assert.match(themed, new RegExp(`--color-accent-hover:\\s*${mix('#0f766e', '#ffffff', 0.25)};`))
  assert.match(themed, /--color-surface:\s*#0f172a;/, 'other tokens stay')
})

test('a theme that would make the app unreadable stops the build with the field and the numbers', () => {
  const bad: [unknown, RegExp][] = [
    [{ accent: 'red' }, /theme\.accent must be a colour like #6366f1/],
    [{ accent: '#fff' }, /theme\.accent must be a colour/],
    [{ accent: '#ffff00' }, /too light for white button text \(contrast 1\.\d+/],
    [{ accent: '#1a1a80' }, /too dark to read as text on the background \(contrast \d\.\d+/],
    [{ colour: '#000000' }, /unknown key "theme\.colour"/],
    ['dark', /"theme" must be an object/],
    [
      { appBg: '#ffffff' },
      /theme\.appBg does not suit the dark theme \(.*contrast 3\.\d+.*"light"/,
    ],
    [{ appBg: '#3a3f4a' }, /theme\.appBg does not suit the dark theme/],
    [{ mode: 'light', appBg: '#111318' }, /theme\.appBg does not suit the light theme/],
    [{ mode: 'sepia' }, /theme\.mode must be "dark" or "light"/],
    [{ mode: 'light', accent: '#e0e7ff' }, /too light for white button text/],
  ]
  for (const [raw, message] of bad) assert.throws(() => parseTheme(raw), message)
  // A contrast failure names the nearest colour of the same field that passes every rule, the other colour kept.
  const nearest = (raw: Record<string, string>): string => {
    try {
      parseTheme(raw)
    } catch (error) {
      return (
        /nearest passing theme\.\w+ is (#[0-9a-f]{6})/.exec((error as Error).message)?.[1] ?? ''
      )
    }
    return ''
  }
  for (const raw of [
    { accent: '#ffff00' },
    { accent: '#1a1a80' },
    { mode: 'light', accent: '#e0e7ff' },
    { appBg: '#3a3f4a', accent: '#0f766e' },
  ]) {
    const field = 'appBg' in raw ? 'appBg' : 'accent'
    const fix = nearest(raw)
    assert.match(fix, /^#[0-9a-f]{6}$/, JSON.stringify(raw))
    assert.doesNotThrow(() => parseTheme({ ...raw, [field]: fix }), JSON.stringify(raw))
  }
  assert.ok(
    contrast('#ffffff', '#6366f1') >= MIN_ON_ACCENT,
    'the template accent passes its own rule',
  )
  assert.deepEqual(parseTheme({ accent: '#6366f1' }), { accent: '#6366f1' })
})

test('the literals theme-config checks against are the tokens index.css holds', () => {
  const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
  assert.match(css, new RegExp(`--color-app-bg:\\s*${DEFAULT_APP_BG};`))
  assert.match(css, new RegExp(`--color-text-muted:\\s*${MUTED_TEXT};`))
  assert.match(css, new RegExp(`--color-accent:\\s*${DEFAULT_ACCENT};`))
})

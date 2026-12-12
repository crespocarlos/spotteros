import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import {
  buildInstanceConfig,
  deriveShortName,
  LANGUAGES,
  loadBrand,
  loadInstance,
  loadOperator,
  parseBrand,
  savedSections,
} from '../brand-config.ts'
import {
  applyTheme,
  contrast,
  DEFAULT_ACCENT,
  DEFAULT_APP_BG,
  MIN_ON_ACCENT,
  MUTED_TEXT,
  mix,
  parseTheme,
  themeWarning,
} from '../theme-config.ts'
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

test('a short name derived from a long name fits the 12-character label and passes parseBrand', () => {
  const cases: [string, string][] = [
    ['Lift Club', 'Lift Club'],
    ['Twelve Chars', 'Twelve Chars'],
    ['The Long Lifting Club', 'The Long'],
    ['Strengthhouse Collective', 'Strengthhous'],
    ['😀😀😀😀😀😀😀 Club', '😀😀😀😀😀😀'],
  ]
  for (const [name, expected] of cases) {
    const shortName = deriveShortName(name)
    assert.equal(shortName, expected, name)
    assert.equal(parseBrand({ brand: { name, shortName } }).shortName, expected)
  }
})

test("the operator facts: a key left out keeps the template's fact, and a bad one names the field", () => {
  const brand = { name: 'x', shortName: 'x' }
  const load = (operator?: unknown) =>
    loadOperator(dir({ 'spotter.config.example.json': JSON.stringify({ brand, operator }) }))
  assert.deepEqual(load().facts, DEFAULT_OPERATOR, "no operator object: the template's facts")
  assert.deepEqual(
    load({ mailProvider: '', hosting: ' Netlify ' }).facts,
    DEFAULT_OPERATOR,
    'keys equal to the defaults',
  )

  const own = load({ model: { company: 'Mistral AI' }, backups: { enabled: false } })
  assert.deepEqual(
    own.facts.model,
    { company: 'Mistral AI', product: '' },
    "the template's product name does not follow another company",
  )
  assert.equal(own.facts.backups.enabled, false)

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

test('the language is checked against LANGUAGES', () => {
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

test('a theme that is not a theme stops the build with the field', () => {
  const bad: [unknown, RegExp][] = [
    [{ accent: 'red' }, /theme\.accent must be a colour like #6366f1/],
    [{ accent: '#fff' }, /theme\.accent must be a colour/],
    [{ colour: '#000000' }, /unknown key "theme\.colour"/],
    ['dark', /"theme" must be an object/],
    [{ mode: 'sepia' }, /theme\.mode must be "dark" or "light"/],
  ]
  for (const [raw, message] of bad) assert.throws(() => parseTheme(raw), message)
})

test('a colour that would make the app hard to read is kept as given, with a warning naming the field, the numbers and the nearest passing colour', () => {
  const unreadable: [Record<string, string>, RegExp][] = [
    [{ accent: '#ffff00' }, /too light for white button text \(contrast 1\.\d+/],
    [{ accent: '#1a1a80' }, /too dark to read as text on the background \(contrast \d\.\d+/],
    [
      { appBg: '#ffffff' },
      /theme\.appBg does not suit the dark theme \(.*contrast 3\.\d+.*"light"/,
    ],
    [{ appBg: '#3a3f4a', accent: '#0f766e' }, /theme\.appBg does not suit the dark theme/],
    [{ mode: 'light', appBg: '#111318' }, /theme\.appBg does not suit the light theme/],
    [{ mode: 'light', accent: '#e0e7ff' }, /too light for white button text/],
  ]
  for (const [raw, message] of unreadable) {
    const theme = parseTheme(raw)
    assert.deepEqual(theme, raw, 'the build uses the colours as given')
    const warning = themeWarning(theme) ?? ''
    assert.match(warning, message)
    // The nearest colour of the same field that passes every rule, the other colour kept.
    const field = 'appBg' in raw ? 'appBg' : 'accent'
    const fix = /nearest passing theme\.(\w+) is (#[0-9a-f]{6})/.exec(warning)
    assert.equal(fix?.[1], field, JSON.stringify(raw))
    assert.equal(themeWarning(parseTheme({ ...raw, [field]: fix?.[2] })), undefined)
  }
  // The build carries the warning and still loads the config.
  const brand = { name: 'x', shortName: 'x' }
  const loaded = loadInstance(
    dir({ 'spotter.config.json': JSON.stringify({ brand, theme: { accent: '#ffff00' } }) }),
  )
  assert.equal(loaded.theme.accent, '#ffff00')
  assert.match(loaded.warnings.join(), /nearest passing theme\.accent/)
  assert.ok(
    contrast('#ffffff', '#6366f1') >= MIN_ON_ACCENT,
    'the template accent passes its own rule',
  )
  assert.equal(themeWarning(parseTheme({ accent: '#6366f1' })), undefined)
  assert.deepEqual(
    loadInstance(dir({ 'spotter.config.json': JSON.stringify({ brand }) })).warnings,
    [],
  )
})

test('the literals theme-config checks against are the tokens index.css holds', () => {
  const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
  assert.match(css, new RegExp(`--color-app-bg:\\s*${DEFAULT_APP_BG};`))
  assert.match(css, new RegExp(`--color-text-muted:\\s*${MUTED_TEXT};`))
  assert.match(css, new RegExp(`--color-accent:\\s*${DEFAULT_ACCENT};`))
})

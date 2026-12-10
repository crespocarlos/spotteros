import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { pathToFileURL } from 'node:url'
import { loadBrand, parseBrand } from '../brand-config.ts'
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

// No text written in a component's props: what a screen reader says or a field shows comes from the dictionaries
// (docs/i18n.md). Biome's `noJsxLiterals` (biome.json) covers the text between tags; its `noStrings` option would
// also flag every `class` and `type`, so the text props are checked here: `aria-label`, `placeholder`, `title`,
// `alt`, `label` and the other spoken ARIA props, whether written `="…"` or as a string inside `{…}`. A value with
// no letter passes (`alt=""`, `", "` in a template). `.ts` files are not scanned: they keep to the convention.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'

const TEXT_PROPS = [
  'aria-label',
  'aria-description',
  'aria-roledescription',
  'aria-valuetext',
  'placeholder',
  'title',
  'alt',
  'label',
]
const PROP = new RegExp(`(?<![\\w-])(${TEXT_PROPS.join('|')})=`, 'g')
// A quoted string or a template literal, escapes included.
const STRING = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g
const LETTER = /\p{L}/u

/** The value after `name=` at `start`: a quoted string, or a `{…}` expression up to its closing brace. */
function valueAt(source: string, start: number): string {
  if (source[start] === '"') return source.slice(start, source.indexOf('"', start + 1) + 1)
  if (source[start] !== '{') return ''
  let depth = 0
  for (let i = start; i < source.length; i++) {
    const quote = source[i]
    if (quote === "'" || quote === '"' || quote === '`') {
      STRING.lastIndex = i
      const match = STRING.exec(source)
      if (match?.index === i) i += match[0].length - 1
      continue
    }
    if (quote === '{') depth++
    if (quote === '}' && --depth === 0) return source.slice(start, i + 1)
  }
  return source.slice(start)
}

/** Each text prop of `source` whose value holds a string with a letter, as `name=value`. */
function textProps(source: string): string[] {
  const found: string[] = []
  for (const match of source.matchAll(PROP)) {
    const value = valueAt(source, match.index + match[0].length)
    const strings = value.startsWith('"') ? [value] : (value.match(STRING) ?? [])
    // The fixed parts of a template only: `${…}` is code.
    const text = strings.map((s) => s.replace(/\$\{[^}]*\}/g, ''))
    if (text.some((s) => LETTER.test(s))) found.push(`${match[1]}=${value}`)
  }
  return found
}

test('the scanner finds text in a prop, written plain or inside an expression, and lets code and empty values pass', () => {
  // `$` apart, so the samples' `${…}` stays text in this file.
  const $ = '$'
  const sample = [
    '<a label="Save" alt="" title={open ? \'Close\' : x.title} />',
    `<b aria-label={\`${$}{n}, ${$}{m}\`} placeholder={invite.placeholder} />`,
    `<c aria-label={\`Rate ${$}{name}\`} data-label="x" class="title" />`,
  ].join('\n')
  assert.deepEqual(textProps(sample), [
    'label="Save"',
    "title={open ? 'Close' : x.title}",
    `aria-label={\`Rate ${$}{name}\`}`,
  ])
})

test('no component writes text in a text prop', () => {
  const src = new URL('../', import.meta.url)
  const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter(
    (file) => file.endsWith('.tsx') && !file.endsWith('.test.tsx') && !file.startsWith('i18n/'),
  )
  assert.ok(files.length > 50, 'the components were found')
  const found = files.flatMap((file) =>
    textProps(readFileSync(new URL(file, src), 'utf8')).map((prop) => `${file}: ${prop}`),
  )
  assert.deepEqual(found, [], 'move the text to the area file of i18n/en/')
})

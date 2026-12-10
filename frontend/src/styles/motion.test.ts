import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')
const motion = read('./motion.css')
const index = read('../index.css')

const reducedBlock = (): string => {
  const start = motion.indexOf('@media (prefers-reduced-motion: reduce)')
  assert.ok(start >= 0, 'has a reduced-motion override')
  return motion.slice(start)
}

describe('motion.css', () => {
  it('is imported by index.css and reuses the duration and easing tokens', () => {
    assert.match(index, /@import '\.\/styles\/motion\.css'/)
    // The tokens are defined once, in @theme; this file only reads them.
    assert.equal(/--duration-(fast|base|slow):\s*\d+ms/.test(motion), false)
    assert.equal(/--ease-(out|in-out):/.test(motion), false)
    assert.match(motion, /var\(--duration-base\)/)
    assert.match(motion, /var\(--ease-out\)/)
  })

  it('enters and exits sheets with @starting-style and discrete display and overlay', () => {
    assert.match(motion, /@starting-style/)
    assert.match(motion, /display var\(--duration-slow\) allow-discrete/)
    assert.match(motion, /overlay var\(--duration-slow\) allow-discrete/)
    assert.match(motion, /\.sheet-dialog::backdrop/)
  })

  it('animates only transform and opacity, and the grid track of a collapsible panel', () => {
    const props = [...motion.matchAll(/transition:\s*([^;]+);/g)].flatMap((m) =>
      (m[1] ?? '').split(',').map((part) => part.trim().split(/\s+/)[0]),
    )
    for (const p of props)
      assert.ok(
        ['opacity', 'display', 'overlay', 'transform', 'grid-template-rows', 'none'].includes(
          p ?? '',
        ),
        p,
      )
    assert.equal(
      /\b(width|height|top|left|margin|padding)\s*:/.test(motion.replace(/\/\*[\s\S]*?\*\//g, '')),
      false,
    )
  })

  it('fades the dialog and slides the panel over the same duration token', () => {
    const sheets = motion.slice(
      motion.indexOf('.sheet-dialog {'),
      motion.indexOf('@starting-style {'),
    )
    assert.doesNotMatch(sheets, /--duration-base/)
    assert.match(sheets, /\.sheet-dialog \{[^}]*opacity var\(--duration-slow\)/)
    assert.match(sheets, /\.sheet-panel \{[^}]*transform var\(--duration-slow\)/)
  })

  it('takes movement away under prefers-reduced-motion', () => {
    const reduced = reducedBlock()
    for (const token of ['--duration-fast', '--duration-base', '--duration-slow']) {
      assert.match(reduced, new RegExp(`${token}:\\s*0\\.01ms`))
    }
    assert.match(reduced, /animation-duration:\s*0\.01ms\s*!important/)
    assert.match(reduced, /transition-duration:\s*0\.01ms\s*!important/)
    assert.match(reduced, /\.sheet-panel[\s\S]*transform:\s*none\s*!important/)
    assert.match(reduced, /\.collapsible\s*\{\s*transition:\s*none/)
    assert.match(reduced, /\.motion-swipe-peek[\s\S]*animation:\s*none/)
    assert.match(reduced, /::view-transition-old\(\*\)[\s\S]*animation:\s*none/)
  })

  it('opens a collapsible panel by growing its grid track, with a fade, and nothing else', () => {
    assert.match(motion, /\.collapsible\s*\{[^}]*grid-template-rows:\s*0fr/)
    assert.match(motion, /\.collapsible\[data-open='true'\]\s*\{[^}]*grid-template-rows:\s*1fr/)
    assert.match(motion, /grid-template-rows var\(--duration-base\)/)
  })

  it('contains a collapsible panel and lets off-screen rows skip layout', () => {
    assert.match(motion, /\.collapsible-inner\s*\{[^}]*contain:\s*layout paint style/)
    assert.match(motion, /\.row-cv\s*\{[^}]*content-visibility:\s*auto/)
    assert.match(motion, /\.row-cv\s*\{[^}]*contain-intrinsic-size/)
  })

  it('the swipe hint gives the row back to the finger when it ends (fill-mode backwards)', () => {
    const rule = /\.motion-swipe-peek\s*\{[^}]*\}/.exec(motion)?.[0] ?? ''
    assert.match(rule, /backwards/)
    assert.match(rule, /1300ms var\(--ease-in-out\) 1 backwards/, 'one calm run of 1.3 s')
    assert.doesNotMatch(rule, /\bboth\b|forwards/)
  })

  it('insets the rest bar from the screen edges by the safe areas, on an index.css height variable', () => {
    assert.match(index, /\.rest-bar\s*\{[^}]*left:\s*max\(0\.75rem, var\(--safe-left\)\)/)
    assert.match(index, /\.rest-bar\s*\{[^}]*right:\s*max\(0\.75rem, var\(--safe-right\)\)/)
    assert.match(index, /--rest-bar-h:\s*5\.25rem/)
  })

  it('gives the tab bar its own view-transition-name', () => {
    const rule = /\.tab-bar\s*{[^}]*}/.exec(index)?.[0] ?? ''
    assert.match(rule, /view-transition-name:\s*tab-bar/)
  })

  it('keeps the tab bar opaque, isolated and edged so nothing shows through or over it', () => {
    const rule = /\.tab-bar\s*{[^}]*}/.exec(index)?.[0] ?? ''
    assert.match(rule, /isolation:\s*isolate/)
    assert.match(rule, /box-shadow:\s*0 -1px 0 var\(--color-border\)/)
    assert.match(/\.tab-pad\s*{[^}]*}/.exec(index)?.[0] ?? '', /overscroll-behavior-y:\s*contain/)
  })

  it('names no card in CSS: the workout card is named at runtime, only during Start', () => {
    assert.doesNotMatch(index + motion, /view-transition-name:\s*workout-card/)
  })

  it('never cross-fades the tab bar in a View Transition', () => {
    const group = /::view-transition-group\(tab-bar\)[^{]*{[^}]*animation:\s*none/.exec(motion)
    assert.ok(group, '::view-transition-group(tab-bar) has animation: none')
    assert.match(motion, /::view-transition-old\(tab-bar\)\s*{\s*display:\s*none/)
  })

  it('the page shell clips horizontal overflow as a safety net', () => {
    assert.match(index, /\.app-shell\s*\{[^}]*overflow-x:\s*clip/)
  })

  it('defines the completion animations', () => {
    for (const c of ['.motion-summary-in', '.motion-rest-progress']) {
      assert.ok(motion.includes(c), c)
    }
  })
})

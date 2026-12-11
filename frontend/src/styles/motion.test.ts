// The two motion rules of the app (AGENTS.md): only transform and opacity animate, and
// prefers-reduced-motion takes the movement away. How each component moves is not pinned here.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')
const motion = read('./motion.css')

const reducedBlock = (): string => {
  const start = motion.indexOf('@media (prefers-reduced-motion: reduce)')
  assert.ok(start >= 0, 'has a reduced-motion override')
  return motion.slice(start)
}

describe('motion.css', () => {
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
})

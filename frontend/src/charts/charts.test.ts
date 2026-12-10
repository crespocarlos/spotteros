import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { contrastRatio, tokenColor } from '../testing/contrast.ts'
import { compact, niceMax, PAD_TOP, PLOT_H, STEP, ticks, xOf, yOf } from './layout.ts'
import { INK, MARK_TOKENS, TEXT_TOKENS } from './palette.ts'

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')
const css = read('../index.css')
const motion = read('../styles/motion.css')
const token = (name: string): string => tokenColor(css, name)

describe('chart colours come from tokens and meet their contrast', () => {
  const cardColours = ['surface', 'surface-2'].map(token)

  it('every colour a chart uses is a var() of a token that index.css defines', () => {
    const vars = Object.values(INK).map((v) => /^var\(--color-([a-z0-9-]+)\)$/.exec(v)?.[1])
    for (const name of vars) {
      assert.ok(name, 'a chart ink is a CSS variable')
      assert.match(css, new RegExp(`--color-${name}:\\s*#[0-9a-fA-F]{6}`), name)
    }
  })

  it('marks have 3:1 against the card and against the selected-column track', () => {
    for (const name of MARK_TOKENS) {
      for (const bg of cardColours) {
        assert.ok(
          contrastRatio(token(name), bg) >= 3,
          `${name} on ${bg}: ${contrastRatio(token(name), bg)}`,
        )
      }
    }
  })

  it('text has 4.5:1 against the card and the track', () => {
    for (const name of TEXT_TOKENS) {
      for (const bg of cardColours) {
        assert.ok(
          contrastRatio(token(name), bg) >= 4.5,
          `${name} on ${bg}: ${contrastRatio(token(name), bg)}`,
        )
      }
    }
  })

  it('the grid is a visible but quiet decoration, apart from the card and the track', () => {
    const grid = token('grid')
    assert.ok(contrastRatio(grid, token('surface')) >= 1.5)
    assert.ok(
      contrastRatio(grid, token('surface')) < 3,
      'a grid darker than the data would compete with it',
    )
  })

  it('no chart source spells a colour out', () => {
    const dir = new URL('./', import.meta.url)
    for (const name of readdirSync(dir).filter(
      (n) => /\.(ts|tsx)$/.test(n) && !n.includes('.test.'),
    )) {
      const source = read(`./${name}`)
      assert.equal(/#[0-9a-fA-F]{3,8}\b/.test(source), false, `${name} has a hex colour`)
      assert.equal(/\b(?:rgb|hsl)a?\(/.test(source), false, `${name} has an rgb or hsl colour`)
      assert.equal(
        /\b(?:slate|indigo|emerald|red|amber)-\d/.test(source),
        false,
        `${name} uses a palette colour`,
      )
    }
  })
})

describe('chart motion', () => {
  it('animates only transform and opacity, and the reduced-motion rules switch it off', () => {
    for (const name of ['chart-grow-y', 'chart-grow-x', 'chart-fade']) {
      const body = new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(motion)?.[1] ?? ''
      assert.ok(body.length > 0, name)
      for (const prop of body.match(/[a-z-]+(?=:)/g) ?? [])
        assert.ok(['opacity', 'transform', 'from'].includes(prop), `${name} animates ${prop}`)
    }
    const reduced = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*)$/.exec(motion)?.[1] ?? ''
    for (const cls of ['.motion-chart-bar', '.motion-chart-bar-x', '.motion-chart-fade'])
      assert.ok(reduced.includes(cls), `${cls} is switched off`)
  })
})

describe('layout', () => {
  it('a column is a 44 px touch target', () => {
    assert.equal(STEP, 44)
    assert.equal(xOf(0), 22)
    assert.equal(xOf(2), 110)
  })
  it('niceMax rounds up to 1, 2, 2.5 or 5 times a power of ten', () => {
    assert.deepEqual(
      [0, 0.4, 3, 7, 12, 23, 45, 101, 1300].map(niceMax),
      [1, 0.5, 5, 10, 20, 25, 50, 200, 2000],
    )
  })
  it('ticks run from 0 to the top', () => {
    assert.deepEqual(ticks(20), [0, 5, 10, 15, 20])
  })
  it('yOf puts the domain on the plot and clamps outside it', () => {
    assert.equal(yOf(0, 0, 10), PAD_TOP + PLOT_H)
    assert.equal(yOf(10, 0, 10), PAD_TOP)
    assert.equal(yOf(5, 0, 10), PAD_TOP + PLOT_H / 2)
    assert.equal(yOf(99, 0, 10), PAD_TOP)
    assert.equal(yOf(-5, 0, 10), PAD_TOP + PLOT_H)
    assert.equal(yOf(3, 3, 3), PAD_TOP + PLOT_H, 'a flat domain does not divide by zero')
  })
  it('compact writes thousands short', () => {
    assert.deepEqual([0, 850, 1200, 12_400].map(compact), ['0', '850', '1.2k', '12k'])
  })
})

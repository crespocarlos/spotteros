import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { contrastRatio as ratio, tokenColor } from './testing/contrast.ts'

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8')
const css = read('./index.css')
const html = read('../index.html')
const viteConfig = read('../vite.config.ts')

describe('the colour token and the safe areas', () => {
  it('defines one background colour, and nothing else spells it out', () => {
    const tokens = css.match(/--color-app-bg:\s*(#[0-9a-fA-F]{6})\s*;/g) ?? []
    assert.equal(tokens.length, 1)
    const value = /--color-app-bg:\s*(#[0-9a-fA-F]{6})/.exec(css)?.[1] ?? ''
    // The page, theme-color and the manifest read the token; no second copy of the value or the old ones.
    assert.match(html, /name="theme-color" content="__APP_BG__"/)
    assert.match(html, /<body style="background-color: __APP_BG__"/)
    assert.match(viteConfig, /background_color: appBg,/)
    assert.match(viteConfig, /theme_color: appBg,/)
    for (const old of ['#0f172a', '#6366f1', value]) {
      assert.equal(html.includes(old), false, `index.html spells out ${old}`)
      assert.equal(viteConfig.includes(old), false, `vite.config.ts spells out ${old}`)
    }
  })

  it('lets the page reach the screen edges and keeps content inside the safe areas', () => {
    assert.match(html, /viewport-fit=cover/)
    for (const side of ['top', 'right', 'bottom', 'left']) {
      assert.match(css, new RegExp(`--safe-${side}: env\\(safe-area-inset-${side}, 0px\\)`))
    }
    // The bottom stack starts above the tab bar, which sits above the home indicator.
    assert.match(
      css,
      /--bar-bottom: calc\(var\(--tab-bar-h\) \+ var\(--safe-bottom\) \+ 0\.75rem\)/,
    )
    assert.match(css, /--tab-bar-h: 3\.5rem/)
    assert.match(css, /\.tab-bar \{[^}]*height: calc\(var\(--tab-bar-h\) \+ var\(--safe-bottom\)\)/)
    assert.match(css, /\.rest-bar \{[^}]*bottom: calc\(var\(--bar-bottom\) \+ var\(--timer-bar-h\)/)
    assert.match(css, /\.sheet-pad \{\s*padding-bottom: calc\(2rem \+ var\(--safe-bottom\)\)/)
    assert.match(css, /\.app-shell \{[^}]*var\(--safe-top\)[^}]*var\(--safe-bottom\)/)
  })

  it('the floating shadow never reaches past the left and right edges (negative spread)', () => {
    const value = /--shadow-floating:\s*([^;]+);/.exec(css)?.[1] ?? ''
    const layers = value.split(/,\s*(?=\d)/)
    assert.ok(layers.length >= 2)
    for (const layer of layers) {
      const [x, , blur, spread] = (
        /^(-?\d+)(?:px)? (-?\d+)(?:px)? (\d+)px (-?\d+)px/.exec(layer.trim()) ?? []
      )
        .slice(1)
        .map(Number)
      assert.equal(x, 0)
      assert.ok((blur as number) / 2 + (spread as number) <= 0, layer)
    }
    assert.equal(css.includes('.rest-scrim'), false)
  })

  it('turns off pull-to-refresh and overscroll on the page', () => {
    assert.match(css, /html,\s*body \{[^}]*overscroll-behavior: none/)
  })
})

describe('the page padding while a workout runs', () => {
  it('clears the whole pinned stack: timer bar, rest bar and their gaps', () => {
    const rule = /\.workout-active-pad\s*\{([^}]*)\}/.exec(css)?.[1] ?? ''
    for (const token of ['--timer-bar-h', '--rest-bar-h', '--bar-gap']) {
      assert.ok(rule.includes(token), `${token} is part of the padding`)
    }
    // Additive to .tab-pad (always on the content): the tab bar's share is not repeated.
    assert.equal(rule.includes('--bar-bottom'), false)
  })
})

describe('the design tokens', () => {
  it('defines colour, radius, type and motion tokens in @theme', () => {
    const tokens = [
      '--color-surface',
      '--color-surface-2',
      '--color-border',
      '--color-text-primary',
      '--color-text-secondary',
      '--color-text-muted',
      '--color-accent',
      '--color-accent-hover',
      '--color-success',
      '--color-danger',
      '--color-warning',
      '--radius-control',
      '--radius-card',
      '--radius-pill',
      '--text-caption',
      '--text-input',
      '--text-prescription',
      '--text-row-title',
    ]
    for (const token of tokens) assert.match(css, new RegExp(`${token}:\\s*[^;]+;`), token)
    assert.match(css, /--text-caption:\s*0\.75rem/, 'supporting text is at least 12px')
    assert.match(css, /--text-input:\s*1rem/, 'inputs are 16px')
    assert.match(css, /--text-prescription:\s*1rem/, 'the prescription is 16px')
    assert.match(css, /--text-row-title:\s*0\.9375rem/, 'a row title is 15px')
  })

  it('defines the motion tokens: three durations and two named easings', () => {
    assert.match(css, /--duration-fast:\s*120ms/)
    assert.match(css, /--duration-base:\s*200ms/)
    assert.match(css, /--duration-slow:\s*320ms/)
    assert.match(css, /--ease-out:\s*cubic-bezier\(0\.2, 0\.8, 0\.2, 1\)/)
    assert.match(css, /--ease-in-out:\s*cubic-bezier\(0\.4, 0, 0\.2, 1\)/)
  })

  it('defines the form spacing scale once: label 6, hint 6, field 20, section 32 px', () => {
    assert.match(css, /--spacing-label-gap:\s*0\.375rem/)
    assert.match(css, /--spacing-hint-gap:\s*0\.375rem/)
    assert.match(css, /--spacing-field-gap:\s*1\.25rem/)
    assert.match(css, /--spacing-section-gap:\s*2rem/)
  })

  it('the page header stays at the top and keeps the safe-area top inset', () => {
    assert.match(css, /\.page-header\s*{[^}]*position:\s*sticky/)
    assert.match(css, /\.page-header\s*{[^}]*padding-top:\s*var\(--safe-top\)/)
  })

  it('keeps raw palette colours and the background literal out of components and screens', () => {
    const dir = new URL('.', import.meta.url)
    const files = ['components', 'screens', 'ui'].flatMap((folder) =>
      readdirSync(new URL(`${folder}/`, dir))
        .filter((name) => name.endsWith('.tsx') && !name.includes('.test.'))
        .map((name) => `${folder}/${name}`),
    )
    assert.ok(files.length > 20)
    for (const file of files) {
      const source = read(`./${file}`)
      assert.equal(source.includes('#111318'), false, `${file} spells out the background`)
      assert.equal(/\b(?:slate|indigo|blue|emerald|red|amber|yellow)-\d/.test(source), false, file)
    }
  })
})

// WCAG contrast from the tokens in index.css (the helper the chart tests share).
const token = (name: string): string => tokenColor(css, name)

const hue = (hex: string): number => {
  const [r, g, b] = [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ]
  const max = Math.max(r, g, b)
  const d = max - Math.min(r, g, b)
  if (d === 0) return 0
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h * 60 + 360) % 360
}
const mix = (top: string, bottom: string, alpha: number): string =>
  `#${[1, 3, 5]
    .map((i) =>
      Math.round(
        Number.parseInt(top.slice(i, i + 2), 16) * alpha +
          Number.parseInt(bottom.slice(i, i + 2), 16) * (1 - alpha),
      )
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`

describe('the Feedback sheet (on the surface panel): rating, Never again and the option labels', () => {
  const panel = token('surface')
  it('the rating buttons: primary text at 4.5:1, a text-muted edge at 3:1', () => {
    assert.ok(ratio(token('text-primary'), panel) >= 4.5)
    assert.ok(ratio(token('text-muted'), panel) >= 3)
    // Pressed: primary text on the accent tint, edged in accent-hover.
    assert.ok(ratio(token('text-primary'), mix(token('accent'), panel, 0.2)) >= 4.5)
    assert.ok(ratio(token('accent-hover'), panel) >= 3)
  })
  it('Never again: danger-soft text at 4.5:1 and a danger edge at 3:1', () => {
    assert.ok(ratio(token('danger-soft'), panel) >= 4.5)
    assert.ok(ratio(token('danger'), panel) >= 3)
  })
  it('"Same movement" and "Same muscles": accent-hover text and edge on the option card (surface-2)', () => {
    assert.ok(ratio(token('accent-hover'), token('surface-2')) >= 4.5)
  })
})

describe('the floating layer (rest bar, timer pill, toast): contrast and separation', () => {
  const float = token('surface-float')
  it('differs from the card and row surfaces by lightness (1.4:1) and by hue (over 20 degrees)', () => {
    for (const name of ['surface', 'surface-2']) {
      assert.ok(ratio(float, token(name)) >= 1.4, `${name} ratio ${ratio(float, token(name))}`)
    }
    const apart = (a: number, b: number): number => Math.min(Math.abs(a - b), 360 - Math.abs(a - b))
    for (const name of ['surface', 'surface-2']) {
      assert.ok(apart(hue(float), hue(token(name))) > 20, name)
    }
    // And it is not the indigo of the actions.
    assert.ok(apart(hue(float), hue(token('accent'))) >= 40)
  })
  it('its 60 percent cyan edge is 3:1 against it, as is the text on it (4.5:1)', () => {
    assert.ok(ratio(mix(token('time'), float, 0.6), float) >= 3)
    assert.ok(ratio(token('text-primary'), float) >= 4.5)
    // The outline buttons: white text, and an edge (text-secondary) that shows as a UI boundary.
    assert.ok(ratio(token('text-secondary'), float) >= 3)
    assert.ok(ratio(token('time'), mix('#ffffff', float, 0.2)) >= 3, 'the fill on the track')
  })
  it('the progress track (white at 20 percent) is lighter than the bar', () => {
    assert.ok(ratio(mix('#ffffff', float, 0.2), float) >= 1.4)
  })
  it('the filled pills (white at 15 percent) carry white text at 4.5:1', () => {
    assert.ok(ratio('#ffffff', mix('#ffffff', float, 0.15)) >= 4.5)
  })
  it('"Rest over": white on the solid green is 4.5:1, and the Dismiss text on white too', () => {
    assert.ok(ratio('#ffffff', token('success-strong')) >= 4.5)
    assert.ok(ratio(token('success-strong'), '#ffffff') >= 4.5)
  })
})

// The light mode (`theme.mode: "light"`): the stylesheet the build produces keeps every colour pair readable, as the dark one does.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { applyTheme, parseTheme } from '../theme-config.ts'
import { contrastRatio, tokenColor } from './testing/contrast.ts'

const css = readFileSync(new URL('./index.css', import.meta.url), 'utf8')
const built = (theme: unknown): ((name: string) => string) => {
  const out = applyTheme(css, parseTheme(theme))
  return (name) => tokenColor(out, name)
}
const WHITE = '#ffffff'

test('the light theme changes every surface, text and status token, and leaves the dark one alone', () => {
  const dark = built(undefined)
  const light = built({ mode: 'light' })
  for (const name of [
    'app-bg',
    'surface',
    'surface-2',
    'border',
    'text-primary',
    'text-muted',
    'success',
    'danger-soft',
    'warning',
    'surface-float',
    'time',
  ]) {
    assert.notEqual(light(name), dark(name), name)
  }
  assert.equal(light('app-bg'), '#f6f7f9')
  assert.equal(light('accent'), '#6366f1', 'the accent is the template accent unless you set one')
  assert.equal(dark('surface'), '#0f172a')
})

test('every text and mark colour of the light theme is readable on the surfaces it is drawn on', () => {
  for (const theme of [{ mode: 'light' }, { mode: 'light', accent: '#0f766e', appBg: '#fafaf9' }]) {
    const t = built(theme)
    const grounds = ['app-bg', 'surface', 'surface-2'].map(t)
    for (const name of [
      'text-primary',
      'text-secondary',
      'text-muted',
      'accent-hover',
      'success-soft',
      'danger-soft',
      'warning-soft',
    ]) {
      for (const ground of grounds)
        assert.ok(
          contrastRatio(t(name), ground) >= 4.5,
          `${name} on ${ground}: ${contrastRatio(t(name), ground).toFixed(2)}`,
        )
    }
    for (const name of ['accent-hover', 'success', 'warning', 'danger-soft']) {
      for (const ground of [t('surface'), t('surface-2')])
        assert.ok(
          contrastRatio(t(name), ground) >= 3,
          `mark ${name} on ${ground}: ${contrastRatio(t(name), ground).toFixed(2)}`,
        )
    }
    const grid = contrastRatio(t('grid'), t('surface'))
    assert.ok(
      grid >= 1.1 && grid < 3,
      `the grid is visible but quieter than the data: ${grid.toFixed(2)}`,
    )
    for (const fill of [
      'accent',
      'accent-hover',
      'accent-pressed',
      'success',
      'success-strong',
      'danger',
    ]) {
      assert.ok(
        contrastRatio(WHITE, t(fill)) >= 4,
        `white on ${fill}: ${contrastRatio(WHITE, t(fill)).toFixed(2)}`,
      )
    }
    assert.ok(
      contrastRatio(t('text-primary'), t('surface-float')) >= 4.5,
      'text on the floating layer',
    )
    assert.ok(
      contrastRatio(t('time'), t('surface-float')) >= 3,
      'the time edge on the floating layer',
    )
  }
})

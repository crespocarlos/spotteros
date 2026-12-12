// The deployment's colours, read at build time from `instance/spotter.config.json` (the `theme` object).
// Pure functions plus one CSS rewrite, so a node test can run them. Colours are applied by rewriting the token
// values in `src/index.css` while it is built: the page's CSP allows no inline <style>, and nothing runs in the
// browser, so a custom theme costs no bytes.

export type Mode = 'dark' | 'light'

export interface Theme {
  /** `dark` (the default) or `light`: which set of surface, text and status tokens the app is built with. */
  mode?: Mode
  /** The page background (also the browser's theme colour and the installed app's splash), `#rrggbb`. */
  appBg?: string
  /** The one accent: primary buttons, selected states, links. `#rrggbb`. */
  accent?: string
}

const HEX = /^#[0-9a-fA-F]{6}$/
const KEYS = ['mode', 'appBg', 'accent'] as const
const MODES: readonly string[] = ['dark', 'light']
// The nearest passing colour is searched in 1% mixes toward black and white.
const MIX_STEPS = 100
// White text on the accent fill (a primary button) and the lighter hover shade as text on the page background.
// The template's own indigo gives 4.47 and 6.2, so these floors let it through and stop an unreadable colour.
export const MIN_ON_ACCENT = 4
export const MIN_HOVER_ON_BG = 4.5
// The faintest text of the app (`--color-text-muted`) must stay readable on the background: the text tokens are
// fixed colours of the mode, so this is what keeps a background of the other mode out. The literals are the
// template's own tokens; brandConfig.test.ts fails when index.css drifts from the dark ones.
export const MIN_TEXT_ON_BG = 4.5
export const MUTED_TEXT = '#8493a8'
export const DEFAULT_APP_BG = '#111318'
export const DEFAULT_ACCENT = '#6366f1'

/** The light mode: the tokens it replaces (every surface, text and status colour; the accent is derived), by CSS custom property. */
export const LIGHT_APP_BG = '#f6f7f9'
export const LIGHT_MUTED_TEXT = '#5b6678'
export const LIGHT_TOKENS: Readonly<Record<string, string>> = {
  '--color-app-bg': LIGHT_APP_BG,
  '--color-surface': '#ffffff',
  '--color-surface-2': '#eef1f5',
  '--color-border': '#cbd2dc',
  '--color-grid': '#d8dee7',
  '--color-text-primary': '#0f172a',
  '--color-text-secondary': '#475569',
  '--color-text-muted': LIGHT_MUTED_TEXT,
  '--color-surface-float': '#d3edf1',
  '--color-time': '#0e7490',
  '--color-success': '#047857',
  '--color-success-soft': '#065f46',
  '--color-danger-soft': '#b91c1c',
  '--color-warning': '#b45309',
  '--color-warning-soft': '#92400e',
}

const channel = (hex: string, i: number): number => Number.parseInt(hex.slice(i, i + 2), 16)

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = channel(hex, i) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

/** WCAG contrast ratio of two `#rrggbb` colours. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Mixes `hex` toward `toward` (`#ffffff` or `#000000`) by `amount` (0 to 1). */
export function mix(hex: string, toward: string, amount: number): string {
  const part = (i: number): string =>
    Math.round(channel(hex, i) + (channel(toward, i) - channel(hex, i)) * amount)
      .toString(16)
      .padStart(2, '0')
  return `#${part(1)}${part(3)}${part(5)}`
}

/** The hover shade of an accent: lighter on a dark page, darker on a light one (it is the link and chart-series colour too). */
export const hoverOf = (accent: string, mode: Mode = 'dark'): string =>
  mode === 'light' ? mix(accent, '#000000', 0.2) : mix(accent, '#ffffff', 0.25)

interface ContrastProblem {
  field: 'appBg' | 'accent'
  /** The colour that breaks the rule. */
  value: string
  message: string
}

/**
 * The first contrast rule the colours break, with the ratio and the floor, or undefined. The one rule set: the
 * build (`loadInstance`), `npm run doctor`, `npm run setup` and the customize page all reach it through `themeWarning`.
 */
function contrastProblem(mode: Mode, bg: string, accent?: string): ContrastProblem | undefined {
  const muted = mode === 'light' ? LIGHT_MUTED_TEXT : MUTED_TEXT
  const mutedOnBg = contrast(muted, bg)
  if (mutedOnBg < MIN_TEXT_ON_BG) {
    return {
      field: 'appBg',
      value: bg,
      message: `instance config: theme.appBg does not suit the ${mode} theme (the faintest text, ${muted}, has contrast ${mutedOnBg.toFixed(2)}, needs ${MIN_TEXT_ON_BG}); pick a ${mode === 'light' ? 'lighter' : 'darker'} colour, or set theme.mode to "${mode === 'light' ? 'dark' : 'light'}"`,
    }
  }
  if (!accent) return undefined
  const onAccent = contrast('#ffffff', accent)
  if (onAccent < MIN_ON_ACCENT) {
    return {
      field: 'accent',
      value: accent,
      message: `instance config: theme.accent is too light for white button text (contrast ${onAccent.toFixed(2)}, needs ${MIN_ON_ACCENT}); pick a darker colour`,
    }
  }
  const hoverOnBg = contrast(hoverOf(accent, mode), bg)
  if (hoverOnBg < MIN_HOVER_ON_BG) {
    return {
      field: 'accent',
      value: accent,
      message: `instance config: theme.accent is too ${mode === 'light' ? 'light' : 'dark'} to read as text on the background (contrast ${hoverOnBg.toFixed(2)}, needs ${MIN_HOVER_ON_BG}); pick a ${mode === 'light' ? 'darker' : 'lighter'} colour or a ${mode === 'light' ? 'lighter' : 'darker'} theme.appBg`,
    }
  }
  return undefined
}

/** The colour closest to `hex` (the least mixed toward black or white, in 1% steps) that `passes`, or undefined. */
function nearestPassing(hex: string, passes: (candidate: string) => boolean): string | undefined {
  for (let step = 1; step <= MIX_STEPS; step++) {
    for (const toward of ['#000000', '#ffffff']) {
      const candidate = mix(hex, toward, step / MIX_STEPS)
      if (passes(candidate)) return candidate
    }
  }
  return undefined
}

/**
 * Checks the `theme` object of a parsed config; throws a message that names the field. Only the shape is refused (an
 * unknown key, a mode or a colour that is not one): a colour that breaks a contrast rule is kept as given and reported
 * by `themeWarning`.
 */
export function parseTheme(raw: unknown): Theme {
  if (raw === undefined) return {}
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('instance config: "theme" must be an object')
  }
  const fields = raw as Record<string, unknown>
  for (const key of Object.keys(fields)) {
    if (!(KEYS as readonly string[]).includes(key))
      throw new Error(`instance config: unknown key "theme.${key}"`)
  }
  const theme: Theme = {}
  if (fields.mode !== undefined) {
    if (typeof fields.mode !== 'string' || !MODES.includes(fields.mode)) {
      throw new Error('instance config: theme.mode must be "dark" or "light"')
    }
    theme.mode = fields.mode as Mode
  }
  for (const key of ['appBg', 'accent'] as const) {
    const value = fields[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || !HEX.test(value)) {
      throw new Error(
        `instance config: theme.${key} must be a colour like #6366f1 (six hex digits)`,
      )
    }
    theme[key] = value.toLowerCase()
  }
  return theme
}

/**
 * The first contrast rule a parsed theme breaks, with the ratio, the floor and the nearest passing colour of the same
 * field (the other colour kept), or undefined when it passes. The build prints it and builds with the colour as given;
 * `npm run doctor` reports it as a warning.
 */
export function themeWarning(theme: Theme): string | undefined {
  const mode: Mode = theme.mode ?? 'dark'
  const bg = theme.appBg ?? (mode === 'light' ? LIGHT_APP_BG : DEFAULT_APP_BG)
  const problem = contrastProblem(mode, bg, theme.accent)
  if (!problem) return undefined
  const nearest = nearestPassing(problem.value, (c) =>
    problem.field === 'appBg'
      ? contrastProblem(mode, c, theme.accent) === undefined
      : contrastProblem(mode, bg, c) === undefined,
  )
  return nearest
    ? `${problem.message}; the nearest passing theme.${problem.field} is ${nearest}`
    : problem.message
}

/** The token values a theme replaces, by CSS custom property. */
export function tokenOverrides(theme: Theme): Record<string, string> {
  const light = theme.mode === 'light'
  const out: Record<string, string> = light ? { ...LIGHT_TOKENS } : {}
  if (theme.appBg) out['--color-app-bg'] = theme.appBg
  // The light accent shades are always set (the dark ones in index.css do not suit a light page); a dark theme only when asked.
  const accent = theme.accent ?? (light ? DEFAULT_ACCENT : undefined)
  if (accent) {
    out['--color-accent'] = accent
    out['--color-accent-hover'] = hoverOf(accent, light ? 'light' : 'dark')
    out['--color-accent-pressed'] = mix(accent, '#000000', light ? 0.35 : 0.18)
  }
  return out
}

/** `css` with each overridden `--name: value;` declaration replaced; throws when a token is not there to replace. */
export function applyTheme(css: string, theme: Theme): string {
  let out = css
  for (const [name, value] of Object.entries(tokenOverrides(theme))) {
    const declaration = new RegExp(`(${name}:\\s*)#[0-9a-fA-F]{6}(\\s*;)`)
    if (!declaration.test(out)) throw new Error(`${name} is missing from src/index.css`)
    out = out.replace(declaration, (_, head: string, tail: string) => `${head}${value}${tail}`)
  }
  return out
}

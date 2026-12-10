// The deployment's colours, read at build time from `instance/spotter.config.json` (the `theme` object).
// Pure functions plus one CSS rewrite, so a node test can run them. Colours are applied by rewriting the token
// values in `src/index.css` while it is built: the page's CSP allows no inline <style>, and nothing runs in the
// browser, so a custom theme costs no bytes.

export interface Theme {
  /** The page background (also the browser's theme colour and the installed app's splash), `#rrggbb`. */
  appBg?: string
  /** The one accent: primary buttons, selected states, links. `#rrggbb`. */
  accent?: string
}

const HEX = /^#[0-9a-fA-F]{6}$/
const KEYS = ['appBg', 'accent'] as const
// White text on the accent fill (a primary button) and the lighter hover shade as text on the page background.
// The template's own indigo gives 4.47 and 6.2, so these floors let it through and stop an unreadable colour.
export const MIN_ON_ACCENT = 4
export const MIN_HOVER_ON_BG = 4.5
// The faintest text of the app (`--color-text-muted`) must stay readable on the background: the text tokens are
// fixed light colours, so this is what keeps a light `appBg` out. Both literals are the template's own tokens;
// brandConfig.test.ts fails when index.css drifts from them.
export const MIN_TEXT_ON_BG = 4.5
export const MUTED_TEXT = '#8493a8'
export const DEFAULT_APP_BG = '#111318'
export const DEFAULT_ACCENT = '#6366f1'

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

/** Checks the `theme` object of a parsed config; throws a message that names the field. */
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
  for (const key of KEYS) {
    const value = fields[key]
    if (value === undefined) continue
    if (typeof value !== 'string' || !HEX.test(value)) {
      throw new Error(
        `instance config: theme.${key} must be a colour like #6366f1 (six hex digits)`,
      )
    }
    theme[key] = value.toLowerCase()
  }
  const bg = theme.appBg ?? DEFAULT_APP_BG
  const mutedOnBg = contrast(MUTED_TEXT, bg)
  if (mutedOnBg < MIN_TEXT_ON_BG) {
    throw new Error(
      `instance config: theme.appBg is too light for the app's text (the faintest text, ${MUTED_TEXT}, has contrast ${mutedOnBg.toFixed(2)}, needs ${MIN_TEXT_ON_BG}); the app has a dark theme only, so pick a darker colour`,
    )
  }
  if (theme.accent) {
    const onAccent = contrast('#ffffff', theme.accent)
    if (onAccent < MIN_ON_ACCENT) {
      throw new Error(
        `instance config: theme.accent is too light for white button text (contrast ${onAccent.toFixed(2)}, needs ${MIN_ON_ACCENT}); pick a darker colour`,
      )
    }
    const hoverOnBg = contrast(mix(theme.accent, '#ffffff', 0.25), bg)
    if (hoverOnBg < MIN_HOVER_ON_BG) {
      throw new Error(
        `instance config: theme.accent is too dark to read as text on the background (contrast ${hoverOnBg.toFixed(2)}, needs ${MIN_HOVER_ON_BG}); pick a lighter colour or a darker theme.appBg`,
      )
    }
  }
  return theme
}

/** The token values a theme replaces, by CSS custom property. */
export function tokenOverrides(theme: Theme): Record<string, string> {
  const out: Record<string, string> = {}
  if (theme.appBg) out['--color-app-bg'] = theme.appBg
  if (theme.accent) {
    out['--color-accent'] = theme.accent
    out['--color-accent-hover'] = mix(theme.accent, '#ffffff', 0.25)
    out['--color-accent-pressed'] = mix(theme.accent, '#000000', 0.18)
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

// The colours a chart may use: tokens from index.css, referenced as CSS variables, so the browser
// resolves them and a chart never holds a colour literal of its own. `charts/charts.test.ts` checks
// that every token named here exists and meets its contrast (3:1 for marks, 4.5:1 for text).

export const INK = {
  /** The main series (bars, lines). */
  series: 'var(--color-accent-hover)',
  /** Met, on track. */
  good: 'var(--color-success)',
  /** Needs a look. */
  warn: 'var(--color-warning)',
  /** Over the line. */
  alert: 'var(--color-danger-soft)',
  grid: 'var(--color-grid)',
  surface: 'var(--color-surface)',
  track: 'var(--color-surface-2)',
  textPrimary: 'var(--color-text-primary)',
  textSecondary: 'var(--color-text-secondary)',
  textMuted: 'var(--color-text-muted)',
} as const

export type Tone = 'series' | 'good' | 'warn' | 'alert'

export const toneInk = (tone: Tone): string => INK[tone]

/** Tokens that draw marks (3:1 against the card), text (4.5:1) and decoration. */
export const MARK_TOKENS = ['accent-hover', 'success', 'warning', 'danger-soft'] as const
export const TEXT_TOKENS = ['text-primary', 'text-secondary', 'text-muted'] as const

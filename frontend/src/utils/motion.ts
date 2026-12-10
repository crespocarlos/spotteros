// Small helpers for the motion system (styles/motion.css).
import { logger } from '../logger.ts'

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The browser can run a sheet's exit transition: `@starting-style` and discrete `display`
 * transitions. Elsewhere a sheet opens and closes at once, which is correct too.
 */
export const sheetMotionSupported = (): boolean =>
  !prefersReducedMotion() &&
  typeof CSS !== 'undefined' &&
  typeof CSS.supports === 'function' &&
  CSS.supports('transition-behavior: allow-discrete') &&
  typeof window !== 'undefined' &&
  'CSSStartingStyleRule' in window

/**
 * How long a sheet is kept drawn while it leaves when the stylesheet's `--duration-slow` cannot be
 * read (it is 320 ms in `index.css`; `styles/motion.css` slides the panel and fades the dialog over it).
 */
export const SHEET_EXIT_MS = 320

const toMs = (value: string): number | null => {
  const m = /^\s*([\d.]+)(ms|s)\s*$/.exec(value)
  if (!m) return null
  const n = Number(m[1]) * (m[2] === 's' ? 1000 : 1)
  return Number.isFinite(n) ? n : null
}

/** How long a sheet is kept drawn while it leaves: the `--duration-slow` token, else the constant. */
export const sheetExitMs = (): number => {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function')
    return SHEET_EXIT_MS
  return (
    toMs(getComputedStyle(document.documentElement).getPropertyValue('--duration-slow')) ??
    SHEET_EXIT_MS
  )
}

/**
 * Run a change of what is on screen (a tab, a day) inside a View Transition when the browser has
 * them and the person has not asked for less motion; otherwise just run it. With `name`, the
 * element marked `data-transition-name="<name>"` carries that `view-transition-name` only from just
 * before the capture until the transition has finished: at rest nothing but the tab bar and the
 * pinned bars is named, so no layer can paint over them.
 */
export const withTransition = (change: () => void, name?: string): void => {
  const start =
    typeof document !== 'undefined' && !prefersReducedMotion()
      ? document.startViewTransition?.bind(document)
      : undefined
  if (!start) {
    change()
    return
  }
  const el = name ? document.querySelector<HTMLElement>(`[data-transition-name="${name}"]`) : null
  if (el && name) el.style.viewTransitionName = name
  const unname = (): void => {
    if (el) el.style.removeProperty('view-transition-name')
  }
  let ran = false
  try {
    const t = start(async () => {
      ran = true
      change()
      // Preact renders in a later task; the new state is captured when this settles.
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    })
    const finished = (t as { finished?: Promise<unknown> } | undefined)?.finished
    if (finished === undefined) unname()
    else void finished.finally(unname)
  } catch (error) {
    logger.warn('vt', error)
    unname()
    if (!ran) change()
  }
}

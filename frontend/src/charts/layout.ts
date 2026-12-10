// Geometry shared by the charts. Sizes are CSS pixels (the SVG is never scaled), so a 12 px label
// is 12 px on the phone, and a column is 44 px wide: the size of a finger.

/** Width of one column (a bar, a point): also the touch target. */
export const STEP = 44
/** Height of the plot area. */
export const PLOT_H = 168
/** Room above the plot for the value labels and below it for the x labels. */
export const PAD_TOP = 24
const PAD_BOTTOM = 28
/** Width of the fixed y axis. */
export const AXIS_W = 40
/** The tick labels' font size: the smallest the app allows. */
export const LABEL = 12

export const SVG_H = PAD_TOP + PLOT_H + PAD_BOTTOM

/** The smallest "round" number (1, 2, 2.5, 5 times a power of ten) at or above `max`. */
export const niceMax = (max: number): number => {
  if (!(max > 0)) return 1
  const exp = 10 ** Math.floor(Math.log10(max))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * exp >= max - 1e-9) return m * exp
  return 10 * exp
}

/** Evenly spaced tick values from 0 to `top` (inclusive). */
export const ticks = (top: number, count = 4): number[] =>
  Array.from({ length: count + 1 }, (_, i) => (top / count) * i)

/** Where `value` sits on the plot, from the top of the svg (domain `[lo, hi]`). */
export const yOf = (value: number, lo: number, hi: number): number =>
  PAD_TOP + PLOT_H - ((Math.min(Math.max(value, lo), hi) - lo) / (hi - lo || 1)) * PLOT_H

/** Compact number: 1 200 as "1.2k", 12 400 as "12k"; small numbers as they are. */
export const compact = (n: number): string =>
  n >= 10_000
    ? `${Math.round(n / 1000)}k`
    : n >= 1000
      ? `${Math.round(n / 100) / 10}k`
      : String(Math.round(n * 10) / 10)

/** The x centre of column `i`. */
export const xOf = (i: number): number => i * STEP + STEP / 2

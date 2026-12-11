import type { ComponentChildren, JSX } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import * as progress from '../i18n/en/progress'
import { AXIS_W, LABEL, STEP, SVG_H, yOf } from './layout'
import { INK } from './palette'

/** One column of a chart: a bar or a point, a week or a workout. */
export interface Column {
  key: string
  /** The x label under the column. */
  label: string
  /** The sentence the readout shows when the column is selected, and the button's name. */
  detail: string
}

/** The visually hidden data table: column headings and one row per column. */
export interface ChartTable {
  head: readonly string[]
  rows: readonly { key: string; cells: readonly string[] }[]
}

interface ChartShellProps {
  /** Unique on the page: names the svg's title and description. */
  id: string
  title: string
  /** One sentence that answers the chart's question. */
  takeaway: string
  /** What the chart shows, for a screen reader. */
  summary: string
  columns: readonly Column[]
  yDomain: readonly [number, number]
  yTicks: readonly { value: number; label: string }[]
  table: ChartTable
  /** What the marks mean, in words and shapes (never colour alone). */
  legend?: string
  hint?: string
  /** The marks, drawn in svg pixels; the column `i` is centred at `i * STEP + STEP / 2`. */
  children: (selected: number | null) => ComponentChildren
}

/**
 * The frame every vertical chart shares: a title, the takeaway sentence, a fixed y axis, a plot
 * that scrolls sideways when it is wider than the phone, a tap-to-select readout (one 44 px
 * button per column, arrow keys move between them) and the hidden data table.
 */
export const ChartShell = ({
  id,
  title,
  takeaway,
  summary,
  columns,
  yDomain,
  yTicks,
  table,
  legend,
  hint = progress.tapColumn,
  children,
}: ChartShellProps): JSX.Element => {
  const [selected, setSelected] = useState<number | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const width = Math.max(columns.length, 1) * STEP
  const [lo, hi] = yDomain

  // The newest column is the one on the right: start scrolled to it.
  useEffect(() => {
    const el = scroller.current
    if (el) el.scrollLeft = el.scrollWidth
  }, [columns.length])

  const move = (e: KeyboardEvent, i: number): void => {
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null
    if (next === null || next < 0 || next >= columns.length) return
    e.preventDefault()
    setSelected(next)
    ;(e.currentTarget as HTMLElement).parentElement?.querySelectorAll('button')[next]?.focus()
  }
  const tabbable = selected ?? columns.length - 1

  return (
    <figure class="m-0 flex flex-col gap-3" data-testid={`chart-${id}`}>
      <figcaption class="flex flex-col gap-1">
        <h3 class="text-row-title text-text-primary">{title}</h3>
        <p class="text-sm text-text-secondary">{takeaway}</p>
      </figcaption>

      <div class="flex">
        <svg
          width={AXIS_W}
          height={SVG_H}
          viewBox={`0 0 ${AXIS_W} ${SVG_H}`}
          aria-hidden="true"
          class="shrink-0"
        >
          {yTicks.map((t) => (
            <text
              key={t.value}
              x={AXIS_W - 6}
              y={yOf(t.value, lo, hi) + 4}
              text-anchor="end"
              font-size={LABEL}
              fill={INK.textMuted}
            >
              {t.label}
            </text>
          ))}
        </svg>
        <div ref={scroller} class="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
          <div class="relative" style={{ width, height: SVG_H }}>
            <svg
              role="img"
              aria-labelledby={`${id}-t ${id}-d`}
              width={width}
              height={SVG_H}
              viewBox={`0 0 ${width} ${SVG_H}`}
              class="block"
            >
              <title id={`${id}-t`}>{title}</title>
              <desc id={`${id}-d`}>{summary}</desc>
              {yTicks.map((t) => (
                <line
                  key={t.value}
                  x1={0}
                  x2={width}
                  y1={yOf(t.value, lo, hi)}
                  y2={yOf(t.value, lo, hi)}
                  stroke={INK.grid}
                  stroke-width={1}
                  stroke-dasharray={t.value === lo ? undefined : '2 4'}
                />
              ))}
              {selected !== null && (
                <rect
                  x={selected * STEP + 2}
                  y={0}
                  width={STEP - 4}
                  height={SVG_H - 22}
                  rx={6}
                  fill={INK.track}
                />
              )}
              {children(selected)}
              {columns.map((c, i) => (
                <text
                  key={c.key}
                  x={i * STEP + STEP / 2}
                  y={SVG_H - 8}
                  text-anchor="middle"
                  font-size={LABEL}
                  fill={selected === i ? INK.textPrimary : INK.textMuted}
                >
                  {c.label}
                </text>
              ))}
            </svg>
            {/* biome-ignore lint/a11y/useSemanticElements: a fieldset lays out unreliably as an absolute flex overlay; the group names the buttons */}
            <div role="group" aria-label={progress.pickColumn(title)} class="absolute inset-0 flex">
              {columns.map((c, i) => (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={selected === i}
                  aria-label={c.detail}
                  tabIndex={i === tabbable ? 0 : -1}
                  onClick={() => setSelected(selected === i ? null : i)}
                  onKeyDown={(e) => move(e, i)}
                  class="h-full min-h-11 shrink-0 rounded-control focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-hover"
                  style={{ width: STEP }}
                />
              ))}
            </div>
          </div>
        </div>
      </div>

      <p class="min-h-6 text-sm text-text-primary" aria-live="polite" data-testid={`readout-${id}`}>
        {selected !== null ? (columns[selected]?.detail ?? '') : hint}
      </p>
      {legend && <p class="text-caption text-text-muted">{legend}</p>}

      <table class="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            {table.head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row) => (
            <tr key={row.key}>
              {row.cells.map((cell, i) =>
                i === 0 ? (
                  <th key={`${row.key}-head`} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={`${row.key}-${table.head[i] ?? i}`}>{cell}</td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

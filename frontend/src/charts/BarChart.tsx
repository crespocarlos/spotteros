import type { JSX } from 'preact'
import * as progress from '../i18n/en/progress'
import { ChartShell, type ChartTable, type Column } from './ChartShell'
import { LABEL, niceMax, PAD_TOP, PLOT_H, STEP, ticks, yOf } from './layout'
import { INK, type Tone, toneInk } from './palette'

export interface BarDatum extends Column {
  value: number
  /** The number written above the bar. */
  valueLabel: string
  tone: Tone
  /** A solid bar met its goal; an outlined one did not (so colour is never the only signal). */
  solid: boolean
  /** A word printed over a shaded column ("Deload"). */
  shade?: string
}

interface BarChartProps {
  id: string
  title: string
  takeaway: string
  summary: string
  data: readonly BarDatum[]
  /** A goal line, drawn dashed with its label. */
  target?: { value: number; label: string }
  /** Heading of the value column in the hidden table. */
  valueHead: string
  legend?: string
  tickLabel?: (n: number) => string
}

const BAR_W = 24

/** Vertical bars, one per column, with an optional goal line and shaded columns. */
export const BarChart = ({
  id,
  title,
  takeaway,
  summary,
  data,
  target,
  valueHead,
  legend,
  tickLabel = String,
}: BarChartProps): JSX.Element => {
  const top = niceMax(Math.max(target?.value ?? 0, ...data.map((d) => d.value)))
  const base = yOf(0, 0, top)
  const width = Math.max(data.length, 1) * STEP
  const table: ChartTable = {
    head: [progress.chartColumn, valueHead, progress.chartDetail],
    rows: data.map((d) => ({ key: d.key, cells: [d.label, String(d.value), d.detail] })),
  }
  return (
    <ChartShell
      id={id}
      title={title}
      takeaway={takeaway}
      summary={summary}
      columns={data}
      yDomain={[0, top]}
      yTicks={ticks(top).map((value) => ({ value, label: tickLabel(value) }))}
      table={table}
      {...(legend ? { legend } : {})}
    >
      {(selected) => (
        <>
          {data.map((d, i) =>
            d.shade ? (
              <g key={`${d.key}-shade`}>
                <rect
                  x={i * STEP + 2}
                  y={0}
                  width={STEP - 4}
                  height={base + 4}
                  rx={6}
                  fill={INK.track}
                />
                <text
                  x={i * STEP + STEP / 2}
                  y={12}
                  text-anchor="middle"
                  font-size={LABEL}
                  fill={INK.textSecondary}
                >
                  {d.shade}
                </text>
              </g>
            ) : null,
          )}
          <g class="motion-chart-fade">
            {data.map((d, i) => {
              const y = yOf(d.value, 0, top)
              const x = i * STEP + (STEP - BAR_W) / 2
              const ink = toneInk(d.tone)
              return (
                <g key={d.key}>
                  {d.value > 0 ? (
                    <rect
                      class="motion-chart-bar"
                      x={x}
                      y={y}
                      width={BAR_W}
                      height={Math.max(base - y, 2)}
                      rx={4}
                      fill={ink}
                      fill-opacity={d.solid ? 1 : 0.25}
                      stroke={ink}
                      stroke-width={selected === i ? 3 : 2}
                    />
                  ) : (
                    <line
                      x1={x}
                      x2={x + BAR_W}
                      y1={base - 1}
                      y2={base - 1}
                      stroke={INK.textMuted}
                      stroke-width={2}
                    />
                  )}
                  <text
                    x={i * STEP + STEP / 2}
                    y={Math.max(y - 6, PAD_TOP - 8 + (d.shade ? 12 : 0))}
                    text-anchor="middle"
                    font-size={LABEL}
                    fill={selected === i ? INK.textPrimary : INK.textSecondary}
                  >
                    {d.valueLabel}
                  </text>
                </g>
              )
            })}
          </g>
          {target && (
            <g>
              <line
                x1={0}
                x2={width}
                y1={yOf(target.value, 0, top)}
                y2={yOf(target.value, 0, top)}
                stroke={INK.textSecondary}
                stroke-width={1.5}
                stroke-dasharray="6 4"
              />
              <text
                x={width - 4}
                y={Math.min(yOf(target.value, 0, top) - 5, PAD_TOP + PLOT_H - 4)}
                text-anchor="end"
                font-size={LABEL}
                fill={INK.textPrimary}
                stroke={INK.surface}
                stroke-width={3}
                paint-order="stroke"
              >
                {target.label}
              </text>
            </g>
          )}
        </>
      )}
    </ChartShell>
  )
}

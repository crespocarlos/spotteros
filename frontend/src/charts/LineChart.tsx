import type { JSX } from 'preact'
import * as progress from '../i18n/en/progress'
import * as session from '../i18n/en/session'
import { ChartShell, type ChartTable, type Column } from './ChartShell'
import { LABEL, STEP, xOf, yOf } from './layout'
import { INK, type Tone, toneInk } from './palette'

export interface LineDatum extends Column {
  /** Null leaves a gap. */
  value: number | null
  /** A second mark on the same column (the planned minutes): a short dash, not a point. */
  reference?: number | null
  /** Draws a "★ PR" badge over the point. */
  pr?: boolean
}

interface Band {
  from: number
  to: number
  /** Written inside the band, so its meaning is never carried by colour alone. */
  label: string
  tone: Tone
}

interface LineChartProps {
  id: string
  title: string
  takeaway: string
  summary: string
  data: readonly LineDatum[]
  yDomain: readonly [number, number]
  yTicks: readonly { value: number; label: string }[]
  bands?: readonly Band[]
  valueHead: string
  referenceHead?: string
  legend?: string
}

/** The runs of consecutive columns that have a value, so a gap breaks the line. */

const runs = (data: readonly LineDatum[]): number[][] => {
  const out: number[][] = []
  let current: number[] = []
  data.forEach((d, i) => {
    if (d.value === null) {
      if (current.length > 0) out.push(current)
      current = []
    } else current.push(i)
  })
  if (current.length > 0) out.push(current)
  return out
}

/** A line of points with optional bands behind it, planned marks and personal-record badges. */
export const LineChart = ({
  id,
  title,
  takeaway,
  summary,
  data,
  yDomain,
  yTicks,
  bands = [],
  valueHead,
  referenceHead,
  legend,
}: LineChartProps): JSX.Element => {
  const [lo, hi] = yDomain
  const width = Math.max(data.length, 1) * STEP
  const hasReference = data.some((d) => d.reference !== undefined && d.reference !== null)
  const table: ChartTable = {
    head: [
      progress.chartColumn,
      valueHead,
      ...(hasReference ? [referenceHead ?? progress.chartPlanned] : []),
      progress.chartDetail,
    ],
    rows: data.map((d) => ({
      key: d.key,
      cells: [
        d.label,
        d.value === null ? progress.chartNone : String(d.value),
        ...(hasReference ? [d.reference == null ? progress.chartNone : String(d.reference)] : []),
        d.detail,
      ],
    })),
  }
  return (
    <ChartShell
      id={id}
      title={title}
      takeaway={takeaway}
      summary={summary}
      columns={data}
      yDomain={yDomain}
      yTicks={yTicks}
      table={table}
      {...(legend ? { legend } : {})}
    >
      {(selected) => (
        <>
          {bands.map((b) => {
            const y1 = yOf(b.to, lo, hi)
            const y2 = yOf(b.from, lo, hi)
            const ink = toneInk(b.tone)
            return (
              <g key={b.label}>
                <rect
                  x={0}
                  y={y1}
                  width={width}
                  height={Math.max(y2 - y1, 1)}
                  fill={ink}
                  fill-opacity={0.14}
                />
                <line
                  x1={0}
                  x2={width}
                  y1={y1}
                  y2={y1}
                  stroke={ink}
                  stroke-width={1}
                  stroke-opacity={0.7}
                />
                <line
                  x1={0}
                  x2={width}
                  y1={y2}
                  y2={y2}
                  stroke={ink}
                  stroke-width={1}
                  stroke-opacity={0.7}
                />
                <text
                  x={4}
                  y={y1 + 14}
                  font-size={LABEL}
                  fill={INK.textSecondary}
                  stroke={INK.surface}
                  stroke-width={3}
                  paint-order="stroke"
                >
                  {b.label}
                </text>
              </g>
            )
          })}
          <g class="motion-chart-fade">
            {data.map((d, i) =>
              d.reference === undefined || d.reference === null ? null : (
                <line
                  key={`${d.key}-ref`}
                  x1={xOf(i) - 10}
                  x2={xOf(i) + 10}
                  y1={yOf(d.reference, lo, hi)}
                  y2={yOf(d.reference, lo, hi)}
                  stroke={INK.textSecondary}
                  stroke-width={3}
                  stroke-linecap="round"
                />
              ),
            )}
            {runs(data).map((run) =>
              run.length > 1 ? (
                <polyline
                  key={`run-${run[0]}`}
                  fill="none"
                  stroke={INK.series}
                  stroke-width={2}
                  stroke-linejoin="round"
                  points={run
                    .map((i) => `${xOf(i)},${yOf(data[i]?.value ?? lo, lo, hi)}`)
                    .join(' ')}
                />
              ) : null,
            )}
            {data.map((d, i) =>
              d.value === null ? null : (
                <g key={d.key}>
                  <circle
                    cx={xOf(i)}
                    cy={yOf(d.value, lo, hi)}
                    r={selected === i ? 6 : 4}
                    fill={INK.series}
                    stroke={INK.surface}
                    stroke-width={2}
                  />
                  {d.pr && (
                    <text
                      x={xOf(i)}
                      y={Math.max(yOf(d.value, lo, hi) - 12, 12)}
                      text-anchor="middle"
                      font-size={LABEL}
                      font-weight={700}
                      fill={INK.textPrimary}
                      stroke={INK.surface}
                      stroke-width={3}
                      paint-order="stroke"
                    >
                      ★ {session.prMark}
                    </text>
                  )}
                </g>
              ),
            )}
          </g>
        </>
      )}
    </ChartShell>
  )
}

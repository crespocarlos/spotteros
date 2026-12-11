import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import * as progress from '../i18n/en/progress'
import { niceMax } from './layout'
import { INK, type Tone, toneInk } from './palette'

export interface BandRow {
  key: string
  label: string
  value: number
  min: number
  max: number
  status: 'below' | 'within' | 'above'
  detail: string
}

interface BandBarsProps {
  id: string
  title: string
  takeaway: string
  summary: string
  rows: readonly BandRow[]
  /** The words after the number: "low", "in range", "high". */
  statusWord: Readonly<Record<BandRow['status'], string>>
}

const TONE: Record<BandRow['status'], Tone> = { below: 'warn', within: 'good', above: 'alert' }

/**
 * Horizontal bars against a target range: each row is a bar for the value and a marked range for
 * the band. Rows share one scale, are 44 px tall buttons (tap for the sentence) and say where
 * they stand in words as well as colour.
 */
export const BandBars = ({
  id,
  title,
  takeaway,
  summary,
  rows,
  statusWord,
}: BandBarsProps): JSX.Element => {
  const [selected, setSelected] = useState<number | null>(null)
  const top = niceMax(Math.max(1, ...rows.map((r) => Math.max(r.value, r.max))))
  return (
    <figure class="m-0 flex flex-col gap-3" data-testid={`chart-${id}`}>
      <figcaption class="flex flex-col gap-1">
        <h3 class="text-row-title text-text-primary">{title}</h3>
        <p class="text-sm text-text-secondary">{takeaway}</p>
      </figcaption>
      <div class="relative">
        <div role="img" aria-label={summary} class="flex flex-col">
          {rows.map((r, i) => (
            <div
              key={r.key}
              class={`grid min-h-11 grid-cols-[6.5rem_1fr_5.5rem] items-center gap-2 rounded-control px-1 ${selected === i ? 'bg-surface-2' : ''}`}
            >
              <span class="text-sm text-text-primary">{r.label}</span>
              <svg
                width="100%"
                height={16}
                viewBox="0 0 100 16"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <rect x={0} y={4} width={100} height={8} rx={2} fill={INK.track} />
                <rect
                  x={(r.min / top) * 100}
                  y={1}
                  width={Math.max(((r.max - r.min) / top) * 100, 1)}
                  height={14}
                  fill="none"
                  stroke={INK.textSecondary}
                  stroke-width={1}
                  stroke-dasharray="3 2"
                  vector-effect="non-scaling-stroke"
                />
                {r.value > 0 && (
                  <rect
                    class="motion-chart-bar-x"
                    x={0}
                    y={4}
                    width={Math.max((r.value / top) * 100, 1)}
                    height={8}
                    rx={2}
                    fill={toneInk(TONE[r.status])}
                  />
                )}
              </svg>
              <span class="text-right text-caption text-text-secondary">
                {r.value} · {statusWord[r.status]}
              </span>
            </div>
          ))}
        </div>
        {/* biome-ignore lint/a11y/useSemanticElements: a fieldset lays out unreliably as an absolute flex overlay; the group names the buttons */}
        <div
          role="group"
          aria-label={progress.pickRow(title)}
          class="absolute inset-0 flex flex-col"
        >
          {rows.map((r, i) => (
            <button
              key={r.key}
              type="button"
              aria-pressed={selected === i}
              aria-label={r.detail}
              onClick={() => setSelected(selected === i ? null : i)}
              class="min-h-11 flex-1 rounded-control focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-hover"
            />
          ))}
        </div>
      </div>
      <p class="min-h-6 text-sm text-text-primary" aria-live="polite" data-testid={`readout-${id}`}>
        {selected !== null ? (rows[selected]?.detail ?? '') : progress.tapRow}
      </p>
      <table class="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th scope="col">{progress.hardSetsTableGroup}</th>
            <th scope="col">{progress.hardSetsTableSets}</th>
            <th scope="col">{progress.hardSetsTableRange}</th>
            <th scope="col">{progress.hardSetsTableStatus}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{r.label}</th>
              <td>{r.value}</td>
              <td>{progress.hardSetsTableRangeValue(r.min, r.max)}</td>
              <td>{statusWord[r.status]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  )
}

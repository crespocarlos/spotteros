// The six charts of the Progress tab, each wired to its pure transform (`stats/progress.ts`): the
// card, the empty state that says how many workouts unlock it, and the takeaway sentence.
import type { ComponentChildren, JSX } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as progress from '../i18n/en/progress'
import { type Band as CoachBand, EFFORT_HIGH, EFFORT_LOW } from '../stats/bands'
import {
  type DurationPoint,
  durationTakeaway,
  type E1rmPoint,
  type EffortPoint,
  type ExerciseProgress,
  e1rmTakeaway,
  effortTakeaway,
  hardSetsForWeek,
  MIN_FOR_TREND,
  type MuscleInfo,
  shortDay,
  unlockText,
  type VolumeWeek,
  volumeTakeaway,
  type WeeklyWorkouts,
} from '../stats/progress'
import { shiftDay, weekStart } from '../stats/weeks'
import type { SessionRow, SetRow } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Select } from '../ui/Select'
import { displayLoad, displayWeight, unitName } from '../utils/units'
import { BandBars, type BandRow } from './BandBars'
import { BarChart } from './BarChart'
import { LineChart } from './LineChart'
import { compact, niceMax, ticks } from './layout'

/** A chart's card. */
export const ChartCard = ({ children }: { children: ComponentChildren }): JSX.Element => (
  <Card class="p-4">{children}</Card>
)

/** What a chart says while it has too little to draw: its question and what unlocks it. */
export const EmptyChart = ({ title, text }: { title: string; text: string }): JSX.Element => (
  <ChartCard>
    <h3 class="text-row-title text-text-primary">{title}</h3>
    <p class="mt-1 text-sm text-text-secondary">{text}</p>
  </ChartCard>
)

// ---------- 1. workouts per week against the plan ----------

export const WorkoutsPerWeekChart = ({ data }: { data: WeeklyWorkouts }): JSX.Element => (
  <ChartCard>
    <BarChart
      id="weekly-workouts"
      title={progress.weeklyTitle}
      takeaway={data.takeaway}
      summary={data.summary}
      valueHead={progress.weeklyValueHead}
      legend={progress.weeklyLegend}
      target={{ value: data.target, label: progress.weeklyTarget(data.target) }}
      data={data.weeks.map((w) => ({
        key: w.start,
        label: w.label,
        detail: w.detail,
        value: w.count,
        valueLabel: String(w.count),
        tone: w.met ? 'good' : 'series',
        solid: w.met,
      }))}
    />
  </ChartCard>
)

// ---------- 2. effort with the coach's thresholds ----------

export const EffortChart = ({ points }: { points: readonly EffortPoint[] }): JSX.Element => {
  const title = progress.effortTitle
  if (points.length < MIN_FOR_TREND) {
    const rated = progress.nounRatedWorkout
    return (
      <EmptyChart
        title={title}
        text={progress.effortEmpty(
          unlockText(points.length, MIN_FOR_TREND, rated.one, rated.other),
        )}
      />
    )
  }
  const summary = progress.effortSummary(points.length, EFFORT_LOW, EFFORT_HIGH)
  return (
    <ChartCard>
      <LineChart
        id="effort"
        title={title}
        takeaway={effortTakeaway(points)}
        summary={summary}
        valueHead={progress.effortValueHead}
        yDomain={[1, 5]}
        yTicks={[1, 2, 3, 4, 5].map((value) => ({ value, label: String(value) }))}
        bands={[
          { from: 1, to: EFFORT_LOW, label: progress.effortEasyBand, tone: 'good' },
          { from: EFFORT_HIGH, to: 5, label: progress.effortHardBand, tone: 'warn' },
        ]}
        data={points.map((p) => ({
          key: String(p.id),
          label: p.label,
          detail: p.detail,
          value: p.value,
        }))}
        legend={progress.effortLegend}
      />
    </ChartCard>
  )
}

// ---------- 3. duration against the plan ----------

export const DurationChart = ({ points }: { points: readonly DurationPoint[] }): JSX.Element => {
  const title = progress.durationTitle
  if (points.length < MIN_FOR_TREND) {
    return (
      <EmptyChart
        title={title}
        text={progress.durationEmpty(unlockText(points.length, MIN_FOR_TREND))}
      />
    )
  }
  const top = niceMax(Math.max(...points.map((p) => Math.max(p.minutes, p.planned ?? 0))))
  return (
    <ChartCard>
      <LineChart
        id="duration"
        title={title}
        takeaway={durationTakeaway(points)}
        summary={progress.durationSummary(points.length)}
        valueHead={progress.durationValueHead}
        referenceHead={progress.durationReferenceHead}
        yDomain={[0, top]}
        yTicks={ticks(top).map((value) => ({ value, label: String(value) }))}
        data={points.map((p) => ({
          key: String(p.id),
          label: p.label,
          detail: p.detail,
          value: p.minutes,
          reference: p.planned,
        }))}
        legend={progress.durationLegend}
      />
    </ChartCard>
  )
}

// ---------- 4. estimated 1RM per exercise ----------

export const E1rmChart = ({
  exercises,
}: {
  exercises: readonly ExerciseProgress[]
}): JSX.Element | null => {
  const [key, setKey] = useState(exercises[0]?.key ?? '')
  const unit = useWeightUnit()
  const current = exercises.find((e) => e.key === key) ?? exercises[0]
  if (!current) return null
  const data = current.points.map((p: E1rmPoint) => ({
    key: String(p.sessionId),
    label: p.label,
    detail: p.detail,
    value: displayWeight(p.value, unit),
    pr: p.pr,
  }))
  const values = data.map((p) => p.value)
  const top = niceMax(Math.max(...values) * 1.1)
  return (
    <ChartCard>
      <div class="mb-4 flex flex-col gap-1">
        <label for="e1rm-exercise" class="text-sm text-text-secondary">
          {progress.e1rmExercise}
        </label>
        <Select
          id="e1rm-exercise"
          value={current.key}
          onChange={(e) => setKey(e.currentTarget.value)}
        >
          {exercises.map((e) => (
            <option key={e.key} value={e.key}>
              {progress.e1rmOption(e.name, e.points.length)}
            </option>
          ))}
        </Select>
      </div>
      <LineChart
        id="e1rm"
        title={progress.e1rmTitle(current.name)}
        takeaway={e1rmTakeaway(current, unit)}
        summary={progress.e1rmSummary(
          current.name,
          unitName(unit),
          current.points.length,
          current.records,
        )}
        valueHead={progress.e1rmValueHead(unit)}
        yDomain={[0, top]}
        yTicks={ticks(top).map((value) => ({ value, label: String(value) }))}
        data={data}
        legend={progress.e1rmLegend}
      />
    </ChartCard>
  )
}

// ---------- 5. weekly volume with the deload week ----------

export const VolumeChart = ({ weeks }: { weeks: readonly VolumeWeek[] }): JSX.Element => {
  const unit = useWeightUnit()
  const name = unitName(unit)
  return (
    <ChartCard>
      <BarChart
        id="volume"
        title={progress.volumeTitle}
        takeaway={volumeTakeaway(weeks, unit)}
        summary={progress.volumeSummary(
          weeks.length,
          name,
          weeks.some((w) => w.deload),
        )}
        valueHead={progress.volumeValueHead[unit]}
        tickLabel={compact}
        legend={progress.volumeLegend}
        data={weeks.map((w) => {
          const value = displayLoad(w.load, unit)
          return {
            key: w.start,
            label: w.label,
            detail: w.detail,
            value,
            valueLabel: compact(value),
            tone: 'series',
            solid: true,
            ...(w.deload ? { shade: progress.volumeShade } : {}),
          }
        })}
      />
    </ChartCard>
  )
}

// ---------- 6. weekly hard sets per muscle group ----------

interface HardSetsChartProps {
  sets: readonly SetRow[]
  sessions: readonly SessionRow[]
  muscles: ReadonlyMap<string, MuscleInfo>
  bands: Readonly<Record<string, CoachBand>>
  today: string
}

export const HardSetsChart = ({
  sets,
  sessions,
  muscles,
  bands,
  today,
}: HardSetsChartProps): JSX.Element => {
  const current = weekStart(today)
  const [back, setBack] = useState(0)
  const week = shiftDay(current, -7 * back)
  const data = useMemo(
    () => hardSetsForWeek(sets, sessions, muscles, bands, week, back === 0),
    [sets, sessions, muscles, bands, week, back],
  )
  const rows: BandRow[] = data.rows.map((r) => ({
    key: r.group,
    label: r.group.replace('+', ' + '),
    value: r.sets,
    min: r.min,
    max: r.max,
    status: r.status,
    detail: r.detail,
  }))
  return (
    <ChartCard>
      <div class="mb-3 flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          onClick={() => setBack(back + 1)}
          disabled={back >= 11}
          aria-label={progress.hardSetsEarlier}
        >
          {progress.hardSetsEarlierButton}
        </Button>
        <span class="text-sm text-text-secondary">
          {back === 0 ? progress.thisWeek : progress.weekOf(shortDay(week))}
        </span>
        <Button
          variant="ghost"
          onClick={() => setBack(back - 1)}
          disabled={back === 0}
          aria-label={progress.hardSetsLater}
        >
          {progress.hardSetsLaterButton}
        </Button>
      </div>
      <BandBars
        id="hard-sets"
        title={progress.hardSetsTitle}
        takeaway={data.takeaway}
        summary={data.summary}
        rows={rows}
        statusWord={progress.hardSetsStatusWord}
      />
      {data.unknownSets > 0 && data.rows.some((r) => r.sets > 0) && (
        <p class="mt-3 text-caption text-text-muted">
          {progress.hardSetsUncounted(data.unknownSets)}
        </p>
      )}
    </ChartCard>
  )
}

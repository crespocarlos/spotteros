import type { JSX } from 'preact'
import { useMemo } from 'preact/hooks'
import { blockWeekCount } from '../../../lib/schedule/weeks.ts'
import {
  ChartCard,
  DurationChart,
  EffortChart,
  EmptyChart,
  HardSetsChart,
  VolumeChart,
  WorkoutsPerWeekChart,
} from '../charts/panels'
import type { SetHistory } from '../hooks/useSetHistory'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as progress from '../i18n/en/progress'
import type { Band } from '../stats/bands'
import { localDay } from '../stats/localDay'
import {
  deloadRange,
  durationPoints,
  effortPoints,
  MIN_FOR_TREND,
  type MuscleInfo,
  unlockText,
  weeklyVolume,
  weeklyWorkouts,
} from '../stats/progress'
import { weeklyTarget } from '../stats/weeks'
import type { Schedule, SessionRow } from '../types'
import { Button } from '../ui/Button'
import { daysBetween, localToday } from '../utils/dates'
import { deloadWeeks } from '../utils/weekPlan'

interface ChartsTabProps {
  sessions: SessionRow[]
  schedule: Schedule
  history: SetHistory
  bands: Record<string, Band>
  /** Bank id to the muscles it trains, from the current block. */
  muscles: ReadonlyMap<string, MuscleInfo>
}

/** What the sets charts show while the sets load, fail or are too few. */
const SetsPlaceholder = ({
  title,
  history,
  text,
}: {
  title: string
  history: SetHistory
  text: string
}): JSX.Element => {
  if (history.status === 'loading') {
    return (
      <div
        class="h-48 animate-pulse rounded-card bg-surface-2"
        data-testid="charts-sets-skeleton"
        role="status"
        aria-label={progress.chartLoading(title)}
      />
    )
  }
  if (history.status === 'error') {
    return (
      <ChartCard>
        <h3 class="text-row-title text-text-primary">{title}</h3>
        <p class="mt-1 text-sm text-text-secondary">{progress.setsFailed}</p>
        <div class="mt-3">
          <Button variant="secondary" onClick={history.retry}>
            {progress.retry}
          </Button>
        </div>
      </ChartCard>
    )
  }
  return <EmptyChart title={title} text={text} />
}

/** The Charts tab: one chart per question, each with its takeaway sentence. */
export function ChartsTab({
  sessions,
  schedule,
  history,
  bands,
  muscles,
}: ChartsTabProps): JSX.Element {
  const today = localToday()
  const weekly = useMemo(
    () =>
      weeklyWorkouts(
        sessions.map((s) => localDay(s.logged_at)).filter(Boolean),
        weeklyTarget(schedule),
        today,
      ),
    [sessions, schedule, today],
  )
  const effort = useMemo(() => effortPoints(sessions), [sessions])
  const duration = useMemo(() => {
    const planned = new Map(
      schedule.days.flatMap((d) =>
        d.estimated_minutes ? [[d.title, d.estimated_minutes] as const] : [],
      ),
    )
    return durationPoints(sessions, planned)
  }, [sessions, schedule])
  const sets = history.status === 'ready' ? history.sets : []
  const workoutsWithSets = useMemo(() => new Set(sets.map((s) => s.session_id)).size, [sets])
  const unit = useWeightUnit()
  const volume = useMemo(() => {
    // The same deload weeks as Today and Plan (`utils/weekPlan.ts`).
    const weeks = blockWeekCount(daysBetween(schedule.from_date, schedule.to_date) + 1)
    const lighter = deloadWeeks(schedule, weeks)
    return weeklyVolume(
      sets,
      sessions,
      today,
      deloadRange(schedule.from_date, lighter, schedule.to_date),
      { unit },
    )
  }, [sets, sessions, today, schedule, unit])

  if (sessions.length === 0) {
    return <EmptyChart title={progress.chartsTitle} text={progress.chartsEmpty} />
  }

  const withSets = progress.nounWorkoutWithSets
  const setsText = progress.confirmSets(
    unlockText(workoutsWithSets, MIN_FOR_TREND, withSets.one, withSets.other),
  )
  return (
    <div class="flex flex-col gap-section-gap">
      <WorkoutsPerWeekChart data={weekly} />
      <EffortChart points={effort} />
      <DurationChart points={duration} />
      {history.status === 'ready' && workoutsWithSets >= MIN_FOR_TREND ? (
        <VolumeChart weeks={volume} />
      ) : (
        <SetsPlaceholder title={progress.volumeTitle} history={history} text={setsText} />
      )}
      {history.status === 'ready' && workoutsWithSets >= 1 ? (
        <HardSetsChart
          sets={sets}
          sessions={sessions}
          muscles={muscles}
          bands={bands}
          today={today}
        />
      ) : (
        <SetsPlaceholder
          title={progress.hardSetsTitle}
          history={history}
          text={progress.logWeight(unlockText(workoutsWithSets, 1, withSets.one, withSets.other))}
        />
      )}
    </div>
  )
}

import type { JSX } from 'preact'
import { useMemo } from 'preact/hooks'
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
import { blockWeekCount, daysBetween, localToday } from '../utils/dates'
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
        aria-label={`Loading ${title}`}
      />
    )
  }
  if (history.status === 'error') {
    return (
      <ChartCard>
        <h3 class="text-row-title text-text-primary">{title}</h3>
        <p class="mt-1 text-sm text-text-secondary">Couldn't load your sets.</p>
        <div class="mt-3">
          <Button variant="secondary" onClick={history.retry}>
            Retry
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
    return (
      <EmptyChart
        title="Charts"
        text="Your first workout unlocks the charts. Each one answers a question about your training."
      />
    )
  }

  const setsText = `Confirm sets in your workouts to see this chart: tap the numbered circles under an exercise. ${unlockText(workoutsWithSets, MIN_FOR_TREND, 'workout with sets', 'workouts with sets')}`
  return (
    <div class="flex flex-col gap-section-gap">
      <WorkoutsPerWeekChart data={weekly} />
      <EffortChart points={effort} />
      <DurationChart points={duration} />
      {history.status === 'ready' && workoutsWithSets >= MIN_FOR_TREND ? (
        <VolumeChart weeks={volume} />
      ) : (
        <SetsPlaceholder title="Weight lifted per week" history={history} text={setsText} />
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
          title="Hard sets per muscle group"
          history={history}
          text={`Log weight and reps in a workout to see how your week compares with the coach's range. ${unlockText(workoutsWithSets, 1, 'workout with sets', 'workouts with sets')}`}
        />
      )}
    </div>
  )
}

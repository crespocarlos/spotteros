import type { JSX } from 'preact'
import { useState } from 'preact/hooks'
import { E1rmChart, EmptyChart } from '../charts/panels'
import type { SetHistory } from '../hooks/useSetHistory'
import { useWeightUnit } from '../hooks/useWeightUnit'
import type { BodyProgress, ExerciseProgress } from '../stats/progress'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { formatWeight } from '../utils/units'

const SHOWN = 5

interface ExercisesTabProps {
  history: SetHistory
  progress: readonly ExerciseProgress[]
  /** Bodyweight reps and timed holds: the best set of each workout. */
  body: { reps: readonly BodyProgress[]; holds: readonly BodyProgress[] }
}

/** The Exercises tab: how each lift is moving (estimated 1RM) and the personal bests. */
export function ExercisesTab({ history, progress, body }: ExercisesTabProps): JSX.Element {
  const [all, setAll] = useState(false)
  const unit = useWeightUnit()
  const title = 'Your lifts'
  if (history.status === 'loading') {
    return (
      <div
        class="h-48 animate-pulse rounded-card bg-surface-2"
        data-testid="exercises-skeleton"
        role="status"
        aria-label="Loading your lifts"
      />
    )
  }
  if (history.status === 'error') {
    return (
      <Card class="p-4">
        <h3 class="text-row-title text-text-primary">{title}</h3>
        <p class="mt-1 text-sm text-text-secondary">Couldn't load your sets.</p>
        <div class="mt-3">
          <Button variant="secondary" onClick={history.retry}>
            Retry
          </Button>
        </div>
      </Card>
    )
  }
  const hasBody = body.reps.length > 0 || body.holds.length > 0
  if (progress.length === 0 && !hasBody) {
    return (
      <EmptyChart
        title={title}
        text="Confirm sets in a workout (tap the numbered circles under an exercise) and your estimated one-rep max for each weighted exercise shows up here, with your best reps and holds for the rest. One workout unlocks the list; two unlock a trend."
      />
    )
  }
  const shown = all ? progress : progress.slice(0, SHOWN)
  return (
    <div class="flex flex-col gap-section-gap">
      {progress.length === 0 ? (
        <EmptyChart
          title="Strength"
          text="Add weight on weighted exercises to see strength trends."
        />
      ) : (
        <E1rmChart exercises={progress} />
      )}
      {progress.length > 0 && (
        <Card class="p-4">
          <h3 class="text-row-title text-text-primary">Personal bests</h3>
          <p class="mt-1 text-sm text-text-secondary">
            Your best estimated one-rep max for each exercise.
          </p>
          <ul class="mt-3 flex flex-col">
            {shown.map((e) => (
              <li key={e.key} class="flex min-h-11 items-center justify-between gap-3">
                <span class="text-sm text-text-primary">{e.name}</span>
                <span class="text-sm text-text-secondary">
                  {formatWeight(e.best, unit)}
                  {e.records > 0 ? ` · ${e.records} ${e.records === 1 ? 'record' : 'records'}` : ''}
                </span>
              </li>
            ))}
          </ul>
          {progress.length > SHOWN && (
            <Button variant="ghost" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${progress.length}`}
            </Button>
          )}
        </Card>
      )}
      <BodyList
        title="Bodyweight reps"
        note="Your most reps in one set for each exercise."
        rows={body.reps}
        unit="reps"
      />
      <BodyList
        title="Timed holds"
        note="Your longest hold for each exercise."
        rows={body.holds}
        unit="s"
      />
    </div>
  )
}

const BodyList = ({
  title,
  note,
  rows,
  unit,
}: {
  title: string
  note: string
  rows: readonly BodyProgress[]
  unit: string
}): JSX.Element | null =>
  rows.length === 0 ? null : (
    <Card class="p-4">
      <h3 class="text-row-title text-text-primary">{title}</h3>
      <p class="mt-1 text-sm text-text-secondary">{note}</p>
      <ul class="mt-3 flex flex-col">
        {rows.map((e) => (
          <li key={e.key} class="flex min-h-11 items-center justify-between gap-3">
            <span class="text-sm text-text-primary">{e.name}</span>
            <span class="text-sm text-text-secondary">
              {e.best} {unit}
              {e.records > 0 ? ` · ${e.records} ${e.records === 1 ? 'record' : 'records'}` : ''}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )

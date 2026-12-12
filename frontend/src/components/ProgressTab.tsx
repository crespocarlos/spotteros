import type { JSX } from 'preact'
import type { DataFailure } from '../data'
import * as app from '../i18n/en/app'
import type { Experience, Goal, Schedule, SessionRow } from '../types'
import { Button } from '../ui/Button'
import { lazyComponent } from '../utils/lazyComponent'

const Skeleton = (): JSX.Element => (
  <div class="flex flex-col gap-4" data-testid="progress-skeleton" aria-busy="true">
    <div class="h-11 animate-pulse rounded-control bg-surface-2" />
    <div class="h-48 animate-pulse rounded-control bg-surface-2" />
  </div>
)

// The stats code (the charts load behind its Charts and Exercises tabs) is a lazy chunk, precached, loaded when
// Progress is first opened.
const Stats = lazyComponent(() => import('./StatsBody').then((m) => m.StatsBody), Skeleton, {
  // The chunk could not be loaded (a deploy replaced it under an open page, or no service worker controls the
  // page and there is no network): say so and offer the retry, then Reload, in place.
  Error: ({ label, onAction }) => (
    <div class="flex flex-col items-center gap-3 py-10 text-center">
      <p class="text-sm text-text-secondary">{app.progressLoadFailed}</p>
      <Button variant="secondary" onClick={onAction}>
        {label}
      </Button>
    </div>
  ),
})

interface ProgressTabProps {
  sessions: SessionRow[]
  schedule: Schedule
  /** The history has loaded. Until then nothing is counted: "0 workouts" would be a lie. */
  ready: boolean
  /** The history request failed. */
  failed: boolean
  onRetry: () => void
  /** The profile, for the coach's weekly ranges (an unknown profile gets the intermediate ones). */
  experience: Experience | null
  goal: Goal | null
  /** Rate a workout from the list (within 24 hours of it). */
  onRate: (sessionId: number, effort: number | null) => void
  onFailure: (failure: DataFailure) => boolean
}

/** The Progress tab: the summary, history, charts and exercises right on the tab, no extra tap. */
export const ProgressTab = ({
  sessions,
  schedule,
  ready,
  failed,
  onRetry,
  experience,
  goal,
  onRate,
  onFailure,
}: ProgressTabProps): JSX.Element => {
  if (!ready && failed) {
    return (
      <div class="flex flex-col items-center gap-3 py-10 text-center" role="alert">
        <p class="text-sm text-text-secondary">{app.historyFailed}</p>
        <Button variant="secondary" onClick={onRetry}>
          {app.retry}
        </Button>
      </div>
    )
  }
  if (!ready) return <Skeleton />
  return (
    <Stats
      sessions={sessions}
      schedule={schedule}
      experience={experience}
      goal={goal}
      onRate={onRate}
      onFailure={onFailure}
    />
  )
}

import type { JSX } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import type { DataFailure } from '../data'
import { useSetHistory } from '../hooks/useSetHistory'
import { useWeightUnit } from '../hooks/useWeightUnit'
import * as progressWords from '../i18n/en/progress'
import { bandsFor } from '../stats/bands'
import {
  bodyProgress,
  exerciseProgress,
  type MuscleInfo,
  recentBodyRecords,
  recentRecords,
} from '../stats/progress'
import { planStreak } from '../stats/weeks'
import type { Experience, Goal, Schedule, SessionRow } from '../types'
import { localToday } from '../utils/dates'
import { exerciseKeysNow, preloadExerciseIds } from '../utils/exerciseKeys'
import { ChartsTab } from './ChartsTab'
import { ExercisesTab } from './ExercisesTab'
import { HistoryTab } from './HistoryTab'
import { SummaryHeader } from './SummaryHeader'

type Tab = 'history' | 'charts' | 'exercises'

const TABS: [Tab, string][] = [
  ['history', progressWords.tabHistory],
  ['charts', progressWords.tabCharts],
  ['exercises', progressWords.tabExercises],
]

interface StatsBodyProps {
  sessions: SessionRow[]
  schedule: Schedule
  experience: Experience | null
  goal: Goal | null
  onRate: (sessionId: number, effort: number | null) => void
  onFailure: (failure: DataFailure) => boolean
}

/** The Progress tab's content: the summary, then History, Charts and Exercises behind a sticky tab bar. */
export const StatsBody = ({
  sessions,
  schedule,
  experience,
  goal,
  onRate,
  onFailure,
}: StatsBodyProps): JSX.Element => {
  const [activeTab, setActiveTab] = useState<Tab>('history')
  const history = useSetHistory(onFailure)
  const unit = useWeightUnit()
  const today = localToday()
  const streak = useMemo(() => planStreak(sessions, schedule, today), [sessions, schedule, today])
  const bands = useMemo(() => bandsFor({ experience, goal }), [experience, goal])

  // A block saved before exercise ids has none: its exercises are keyed the way their sets were
  // saved (the generated id map), which loads once and re-renders this.
  const [mapReady, setMapReady] = useState(false)
  const needsMap = useMemo(
    () => schedule.days.some((d) => d.exercises.some((e) => !e.id)),
    [schedule],
  )
  useEffect(() => {
    if (!needsMap) return
    let cancelled = false
    void preloadExerciseIds().then(() => {
      if (!cancelled) setMapReady(true)
    })
    return () => {
      cancelled = true
    }
  }, [needsMap])

  // What the current block knows about its exercises: their names and the muscles they train.
  const { names, muscles } = useMemo(() => {
    const n = new Map<string, string>()
    const m = new Map<string, MuscleInfo>()
    for (const day of schedule.days) {
      const keys = exerciseKeysNow(day.exercises) ?? day.exercises.map((e) => e.id || '')
      day.exercises.forEach((ex, i) => {
        const key = keys[i]
        if (!key) return
        n.set(key, ex.name)
        if (ex.muscle_groups?.length) {
          m.set(key, { primary: ex.muscle_groups, secondary: ex.secondary_muscles ?? [] })
        }
      })
    }
    return { names: n, muscles: m }
    // `mapReady` is read through `exerciseKeysNow`, which changes once the map has loaded.
  }, [schedule, mapReady])

  const progress = useMemo(
    () => (history.status === 'ready' ? exerciseProgress(history.sets, sessions, names, unit) : []),
    [history, sessions, names, unit],
  )
  const body = useMemo(
    () =>
      history.status === 'ready'
        ? bodyProgress(history.sets, sessions, names)
        : { reps: [], holds: [] },
    [history, sessions, names],
  )
  // Records set in the last 30 days, of every kind: strength, bodyweight reps and holds.
  const records =
    history.status === 'ready'
      ? recentRecords(progress, today).count + recentBodyRecords(body, today)
      : null

  return (
    <div class="flex min-w-0 flex-col gap-4">
      <SummaryHeader
        sessions={sessions}
        schedule={schedule}
        today={today}
        streak={streak}
        records={records}
      />

      <div
        role="tablist"
        aria-label={progressWords.sectionsLabel}
        class="sticky top-(--safe-top) z-10 bg-app-bg py-2"
      >
        <div class="flex gap-1 rounded-control bg-surface-2 p-1">
          {TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              id={`progress-tab-${id}`}
              aria-selected={activeTab === id}
              aria-controls="progress-panel"
              onClick={() => setActiveTab(id)}
              class={`min-h-11 flex-1 rounded-control text-sm font-medium transition-colors duration-(--duration-fast) ease-out ${
                activeTab === id
                  ? 'bg-border text-text-primary'
                  : 'text-text-secondary hover:text-text-primary'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div
        id="progress-panel"
        role="tabpanel"
        aria-labelledby={`progress-tab-${activeTab}`}
        class="pb-4"
      >
        {activeTab === 'history' && (
          <HistoryTab sessions={sessions} schedule={schedule} onRate={onRate} />
        )}
        {activeTab === 'charts' && (
          <ChartsTab
            sessions={sessions}
            schedule={schedule}
            history={history}
            bands={bands}
            muscles={muscles}
          />
        )}
        {activeTab === 'exercises' && (
          <ExercisesTab history={history} progress={progress} body={body} />
        )}
      </div>
    </div>
  )
}

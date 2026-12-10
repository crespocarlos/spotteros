import type { JSX } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import { localDay } from '../stats/localDay'
import { heatmapSummary, monthSummary } from '../stats/progress'
import type { Schedule, SessionRow } from '../types'
import { Card } from '../ui/Card'
import { buildCompactGrid, buildMonthGrid, toDateStr, todayDate } from '../utils/statsUtils'
import { WorkoutList } from './WorkoutList'

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

interface HistoryTabProps {
  sessions: SessionRow[]
  schedule: Schedule
  onRate: (sessionId: number, effort: number | null) => void
}

/** The History tab: the workout list, the month calendar and the six-month heatmap. */
export function HistoryTab({ sessions, schedule, onRate }: HistoryTabProps): JSX.Element {
  const today = useMemo(() => todayDate(), [])
  const [viewYear, setViewYear] = useState(today.getFullYear())
  const [viewMonth, setViewMonth] = useState(today.getMonth())

  const isCurrentMonth = viewYear === today.getFullYear() && viewMonth === today.getMonth()

  function prevMonth(): void {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1)
      setViewMonth(11)
    } else {
      setViewMonth((m) => m - 1)
    }
  }

  function nextMonth(): void {
    if (isCurrentMonth) return
    if (viewMonth === 11) {
      setViewYear((y) => y + 1)
      setViewMonth(0)
    } else {
      setViewMonth((m) => m + 1)
    }
  }

  const dates = useMemo(
    () => sessions.map((s) => localDay(s.logged_at)).filter(Boolean),
    [sessions],
  )
  const dateSet = useMemo(() => new Set(dates), [dates])
  const { label: monthLabel, rows } = useMemo(
    () => buildMonthGrid(dateSet, viewYear, viewMonth),
    [dateSet, viewYear, viewMonth],
  )
  const compactGrid = useMemo(() => buildCompactGrid(), [])
  const perDay = useMemo(() => {
    const counts = new Map<string, number>()
    for (const d of dates) counts.set(d, (counts.get(d) ?? 0) + 1)
    return counts
  }, [dates])
  const todayStr = toDateStr(today)
  const monthDays = rows
    .flat()
    .filter((c) => c.attended && c.date !== null)
    .map((c) => c.date as number)
  const windowDays = useMemo(() => {
    const inWindow = new Set(compactGrid.flat().filter((d): d is string => d !== null))
    return dates.filter((d) => inWindow.has(d))
  }, [compactGrid, dates])

  if (sessions.length === 0) {
    return (
      <Card class="p-4">
        <h3 class="text-row-title text-text-primary">Your workouts</h3>
        <p class="mt-1 text-sm text-text-secondary">
          Finish your first workout and it shows up here, with a calendar of the days you trained.
        </p>
      </Card>
    )
  }

  return (
    <div class="flex flex-col gap-section-gap">
      <WorkoutList sessions={sessions} schedule={schedule} onRate={onRate} />

      <Card class="p-4">
        <div class="mb-2 flex items-center justify-between">
          <h3 class="text-row-title text-text-primary">{monthLabel}</h3>
          <div class="flex gap-2">
            <button
              type="button"
              onClick={prevMonth}
              class="flex h-11 w-11 items-center justify-center rounded-control text-text-secondary transition-colors hover:bg-surface-2 hover:text-text-primary"
              aria-label="Previous month"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={nextMonth}
              disabled={isCurrentMonth}
              class={`flex h-11 w-11 items-center justify-center rounded-control transition-colors ${
                isCurrentMonth
                  ? 'cursor-default text-text-muted'
                  : 'text-text-secondary hover:bg-surface-2 hover:text-text-primary'
              }`}
              aria-label="Next month"
            >
              ›
            </button>
          </div>
        </div>
        <div role="img" aria-label={monthSummary(monthLabel, monthDays)} data-testid="calendar">
          <div class="mb-1 grid grid-cols-7 gap-0.5 text-center" aria-hidden="true">
            {DAY_LABELS.map((label, i) => (
              <div key={i} class="text-caption font-medium text-text-muted">
                {label}
              </div>
            ))}
          </div>
          <div class="grid grid-cols-7 gap-0.5" aria-hidden="true">
            {rows.flat().map((cell, i) => (
              <div
                key={i}
                class={`relative flex aspect-square items-center justify-center rounded-control text-sm ${
                  cell.date === null
                    ? ''
                    : cell.isFuture
                      ? 'text-text-muted'
                      : cell.attended
                        ? 'bg-accent font-semibold text-white'
                        : cell.isToday
                          ? 'font-semibold text-text-primary ring-2 ring-border ring-offset-1 ring-offset-surface'
                          : 'text-text-secondary'
                } ${cell.attended && cell.isToday ? 'ring-2 ring-accent-hover ring-offset-1 ring-offset-surface' : ''}`}
              >
                {cell.date}
                {cell.attended && <span class="absolute bottom-1 h-1 w-1 rounded-pill bg-white" />}
              </div>
            ))}
          </div>
        </div>
        <p class="mt-2 text-caption text-text-muted">
          Filled days with a dot are days you trained. {monthSummary(monthLabel, monthDays)}
        </p>
      </Card>

      <Card class="p-4">
        <h3 class="text-row-title text-text-primary">Last 6 months</h3>
        <div
          role="img"
          aria-label={heatmapSummary(windowDays)}
          class="mt-3 flex gap-px"
          data-testid="heatmap"
        >
          {compactGrid.map((week, wi) => (
            <div key={wi} class="flex flex-1 flex-col gap-px">
              {week.map((date, di) => {
                const n = date === null ? 0 : (perDay.get(date) ?? 0)
                return (
                  <div
                    key={di}
                    class={`aspect-square w-full rounded-sm ${
                      date === null
                        ? 'bg-transparent'
                        : n > 1
                          ? 'bg-accent-hover'
                          : n === 1
                            ? 'bg-accent'
                            : 'bg-surface-2'
                    } ${date === todayStr ? 'ring-1 ring-text-secondary' : ''}`}
                  />
                )
              })}
            </div>
          ))}
        </div>
        <p class="mt-2 text-caption text-text-muted">
          {heatmapSummary(windowDays)} A lighter square is a day with two workouts.
        </p>
      </Card>
    </div>
  )
}

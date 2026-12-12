import type { JSX } from 'preact'
import * as app from '../i18n/en/app'
import { LANGUAGE, languageName } from '../i18n/format'
import type { Schedule } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { coachLines } from '../utils/coachLines'
import { blockProgress, blockWeekCount, formatDate, localToday } from '../utils/dates'
import { lazyComponent } from '../utils/lazyComponent'
import type { WeekAdjustment } from '../utils/weekAdjust'
import { blockWeek, deloadWeeks } from '../utils/weekPlan'
import { BlockWeekLine } from './BlockWeekLine'
import { DaySummary } from './DaySummary'

interface PlanTabProps {
  schedule: Schedule
  activeDay: number | null
  startDisabled: boolean
  /** The next block is late (`stats/planOverdue`): Today carries the card, so the ended headline points there. */
  nextBlockLate: boolean
  /** How the sets of `weekDay`'s week were adjusted from the week before; said under the week line. Default: none. */
  weekAdjustment?: WeekAdjustment
  /** The day the week line reads (`useAppData`'s `weekDay`), so it matches Today; the headline stays on today. */
  weekDay: string
  /** "Start this day instead": begin that day's workout now. */
  onStartDay: (idx: number) => void
  /** "Ask for a new block": opens the request sheet. Absent: no button. */
  onNewBlock?: () => void
  /** "What the coach used for this block": opens the summary; shown only when given and the block stores one. */
  onCoachInputs?: () => void
}

/** A stand-in for the coach's card while its chunk loads. */
const CoachNoteSkeleton = (): JSX.Element => (
  <div
    class="h-24 animate-pulse rounded-card border border-border bg-surface-2"
    aria-hidden="true"
  />
)

const CoachNote = lazyComponent(
  () => import('./CoachNoteBody').then((m) => m.CoachNoteBody),
  CoachNoteSkeleton,
)

// The strip shows weeks that build and the lighter ones (`deloadWeeks`: the week plan's, else the
// last week). The block's length is its own dates.
const weekStrip = (
  weeks: number,
  lighter: readonly number[],
): { week: number; deload: boolean }[] =>
  Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    deload: lighter.includes(i + 1),
  }))

/** Which weeks build up and which are lighter, for any week count (the deloads end the block). */
const weeksCopy = (weeks: number, lighter: readonly number[]): string => {
  const build = app.weeksBuild(Math.min(weeks + 1, ...lighter))
  return lighter.length === 0 ? build : app.weeksLighter(build, lighter)
}

// Whole class names, so Tailwind finds them: up to four weeks share a row, more wrap onto two.
const columnsFor = (weeks: number): string =>
  weeks <= 2 ? 'grid-cols-2' : weeks === 3 ? 'grid-cols-3' : 'grid-cols-4'

const headline = (
  p: ReturnType<typeof blockProgress>,
  late: boolean,
): { main: string; sub: string } => {
  if (p.state === 'upcoming')
    return { main: app.headlineUpcoming, sub: app.headlineDays(p.totalDays) }
  if (p.state === 'ended')
    return { main: app.headlineEnded, sub: late ? app.headlineLate : app.headlineOnItsWay }
  return {
    main: app.headlineDay(p.dayNumber, p.totalDays),
    sub: app.headlineDaysLeft(p.daysLeft),
  }
}

/** Plan: the block, where you are in it, the coach's note, the block's weeks and every workout. */
export const PlanTab = ({
  schedule,
  activeDay,
  startDisabled,
  nextBlockLate,
  weekAdjustment = 'none',
  weekDay,
  onStartDay,
  onNewBlock,
  onCoachInputs,
}: PlanTabProps): JSX.Element => {
  const today = localToday()
  const progress = blockProgress(schedule.from_date, schedule.to_date, today)
  const { main, sub } = headline(progress, nextBlockLate)
  const weeks = blockWeekCount(progress.totalDays)
  const lighter = deloadWeeks(schedule, weeks)
  const thisWeek = blockWeek(schedule, weekDay)
  const hasNote = coachLines(schedule).length > 0
  return (
    <>
      <Card class="flex flex-col gap-1 p-4">
        <h2 class="text-xl font-semibold text-text-primary">{main}</h2>
        <p class="text-sm text-text-secondary">{sub}</p>
        {thisWeek && <BlockWeekLine week={thisWeek} adjustment={weekAdjustment} />}
        <p class="text-caption text-text-muted">
          {app.dates(
            formatDate(schedule.from_date),
            formatDate(schedule.to_date),
            schedule.days.length,
          )}
        </p>
        {/* A block keeps the language it was written in (unstamped: English) until the next one. */}
        {(schedule.language ?? 'en') !== LANGUAGE && (
          <p class="text-caption text-text-muted">
            {app.blockLanguage(languageName(schedule.language ?? 'en'))}
          </p>
        )}
      </Card>

      {hasNote && <CoachNote schedule={schedule} />}

      <Card class="p-4">
        <h2 class="mb-2 text-base font-semibold text-text-primary">{app.weeksTitle(weeks)}</h2>
        <ol class={`grid ${columnsFor(weeks)} gap-2`}>
          {weekStrip(weeks, lighter).map((w) => {
            const current = progress.state === 'active' && progress.week === w.week
            return (
              <li
                key={w.week}
                aria-current={current ? 'step' : undefined}
                class={`flex flex-col items-center rounded-control border px-1 py-2 text-center ${
                  current ? 'border-accent bg-accent/15' : 'border-border'
                } ${w.deload ? 'border-dashed' : ''}`}
              >
                <span class="text-caption text-text-muted">{app.week(w.week)}</span>
                <span
                  class={`text-sm font-semibold ${w.deload ? 'text-warning-soft' : 'text-text-primary'}`}
                >
                  {w.deload ? app.deload : app.build}
                </span>
              </li>
            )
          })}
        </ol>
        <p class="mt-2 text-caption text-text-muted">{weeksCopy(weeks, lighter)}</p>
      </Card>

      <h2 class="mt-2 text-base font-semibold text-text-primary">{app.workoutsTitle}</h2>
      {schedule.days.map((day, idx) => (
        <Card key={idx} class={activeDay !== null && activeDay !== idx ? 'opacity-60' : ''}>
          <DaySummary
            day={day}
            startLabel={activeDay === null ? app.startInstead : undefined}
            startDisabled={startDisabled}
            onStart={() => onStartDay(idx)}
          />
        </Card>
      ))}

      <div class="mt-2 flex flex-col gap-2">
        {schedule.inputs && onCoachInputs && (
          <Button full variant="ghost" onClick={onCoachInputs}>
            {app.coachInputs}
          </Button>
        )}
        {onNewBlock && (
          <Button full variant="secondary" onClick={onNewBlock}>
            {app.newBlock}
          </Button>
        )}
      </div>
    </>
  )
}

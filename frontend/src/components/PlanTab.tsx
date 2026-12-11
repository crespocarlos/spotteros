import type { JSX } from 'preact'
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
): { week: number; label: 'Build' | 'Deload' }[] =>
  Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    label: lighter.includes(i + 1) ? 'Deload' : 'Build',
  }))

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

/** Which weeks build up and which are lighter, for any week count (the deloads end the block). */
const weeksCopy = (weeks: number, lighter: readonly number[]): string => {
  const first = Math.min(weeks + 1, ...lighter)
  const build =
    first <= 1 ? '' : first === 2 ? 'Week 1 builds up.' : `Weeks 1 to ${first - 1} build up.`
  if (lighter.length === 0) return build
  const which =
    lighter.length === 1
      ? `Week ${lighter[0]} is`
      : `Weeks ${lighter.slice(0, -1).join(', ')} and ${lighter[lighter.length - 1]} are`
  return `${build} ${which} lighter so you recover before the next block.`.trim()
}

// Whole class names, so Tailwind finds them: up to four weeks share a row, more wrap onto two.
const columnsFor = (weeks: number): string =>
  weeks <= 2 ? 'grid-cols-2' : weeks === 3 ? 'grid-cols-3' : 'grid-cols-4'

const headline = (
  p: ReturnType<typeof blockProgress>,
  late: boolean,
): { main: string; sub: string } => {
  if (p.state === 'upcoming') return { main: 'Starts soon', sub: `${p.totalDays} days` }
  if (p.state === 'ended')
    return {
      main: 'This block has ended',
      sub: late ? 'The next one is late: see Today' : 'A new one is on its way',
    }
  return {
    main: `Day ${p.dayNumber} of ${p.totalDays}`,
    sub: p.daysLeft === 1 ? '1 day left' : `${p.daysLeft} days left`,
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
          {formatDate(schedule.from_date)} → {formatDate(schedule.to_date)} · {schedule.days.length}{' '}
          workouts
        </p>
      </Card>

      {hasNote && <CoachNote schedule={schedule} />}

      <Card class="p-4">
        <h2 class="mb-2 text-base font-semibold text-text-primary">
          {weeks === 1 ? 'The week' : `The ${WORDS[weeks] ?? weeks} weeks`}
        </h2>
        <ol class={`grid ${columnsFor(weeks)} gap-2`}>
          {weekStrip(weeks, lighter).map((w) => {
            const current = progress.state === 'active' && progress.week === w.week
            return (
              <li
                key={w.week}
                aria-current={current ? 'step' : undefined}
                class={`flex flex-col items-center rounded-control border px-1 py-2 text-center ${
                  current ? 'border-accent bg-accent/15' : 'border-border'
                } ${w.label === 'Deload' ? 'border-dashed' : ''}`}
              >
                <span class="text-caption text-text-muted">Week {w.week}</span>
                <span
                  class={`text-sm font-semibold ${w.label === 'Deload' ? 'text-warning-soft' : 'text-text-primary'}`}
                >
                  {w.label}
                </span>
              </li>
            )
          })}
        </ol>
        <p class="mt-2 text-caption text-text-muted">{weeksCopy(weeks, lighter)}</p>
      </Card>

      <h2 class="mt-2 text-base font-semibold text-text-primary">Workouts in this block</h2>
      {schedule.days.map((day, idx) => (
        <Card key={idx} class={activeDay !== null && activeDay !== idx ? 'opacity-60' : ''}>
          <DaySummary
            day={day}
            startLabel={activeDay === null ? 'Start this day instead' : undefined}
            startDisabled={startDisabled}
            onStart={() => onStartDay(idx)}
          />
        </Card>
      ))}

      <div class="mt-2 flex flex-col gap-2">
        {schedule.inputs && onCoachInputs && (
          <Button full variant="ghost" onClick={onCoachInputs}>
            What the coach used for this block
          </Button>
        )}
        {onNewBlock && (
          <Button full variant="secondary" onClick={onNewBlock}>
            Ask for a new block
          </Button>
        )}
      </div>
    </>
  )
}

import type { JSX } from 'preact'
import { COACH_DISCLAIMER } from '../constants/copy'
import type { Schedule } from '../types'
import { Card } from '../ui/Card'
import { blockProgress, blockWeekCount, formatDate, localToday } from '../utils/dates'
import { DaySummary } from './DaySummary'

interface PlanTabProps {
  schedule: Schedule
  activeDay: number | null
  startDisabled: boolean
  /** The next block is late (`stats/planOverdue`): Today carries the card, so the ended headline points there. */
  nextBlockLate: boolean
  /** "Start this day instead": begin that day's workout now. */
  onStartDay: (idx: number) => void
}

// The schedule carries no per-week phase, so the strip shows only what a block always is: weeks
// that build and a lighter last week (the deload). The block's length is its own dates.
const weekStrip = (weeks: number): { week: number; label: 'Build' | 'Deload' }[] =>
  Array.from({ length: weeks }, (_, i) => ({
    week: i + 1,
    label: i + 1 === weeks ? 'Deload' : 'Build',
  }))

const WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight']

/** Which weeks build up, for any week count (a lone week has nothing before the deload). */
const buildUpCopy = (weeks: number): string =>
  weeks <= 1 ? '' : weeks === 2 ? 'Week 1 builds up.' : `Weeks 1 to ${weeks - 1} build up.`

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
  onStartDay,
}: PlanTabProps): JSX.Element => {
  const progress = blockProgress(schedule.from_date, schedule.to_date, localToday())
  const { main, sub } = headline(progress, nextBlockLate)
  const weeks = blockWeekCount(progress.totalDays)
  return (
    <>
      <Card class="flex flex-col gap-1 p-4">
        <h2 class="text-xl font-semibold text-text-primary">{main}</h2>
        <p class="text-sm text-text-secondary">{sub}</p>
        <p class="text-caption text-text-muted">
          {formatDate(schedule.from_date)} → {formatDate(schedule.to_date)} · {schedule.days.length}{' '}
          workouts
        </p>
      </Card>

      {schedule.coach_note && (
        <Card class="flex flex-col gap-1 p-4">
          <h2 class="text-base font-semibold text-text-primary">Coach's note</h2>
          <p class="text-sm text-text-secondary">{schedule.coach_note}</p>
          <p class="text-caption text-text-muted">{COACH_DISCLAIMER}</p>
        </Card>
      )}

      <Card class="p-4">
        <h2 class="mb-2 text-base font-semibold text-text-primary">
          {weeks === 1 ? 'The week' : `The ${WORDS[weeks] ?? weeks} weeks`}
        </h2>
        <ol class={`grid ${columnsFor(weeks)} gap-2`}>
          {weekStrip(weeks).map((w) => {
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
        <p class="mt-2 text-caption text-text-muted">
          {buildUpCopy(weeks)} Week {weeks} is lighter so you recover before the next block.
        </p>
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
    </>
  )
}

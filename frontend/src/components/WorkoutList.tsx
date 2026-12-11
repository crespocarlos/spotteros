import type { JSX } from 'preact'
import { useMemo, useState } from 'preact/hooks'
import * as progress from '../i18n/en/progress'
import { openSheet } from '../sheets'
import {
  type BlockGroup,
  FIRST_WORKOUTS,
  groupSessionsIntoBlocks,
  rangeLabel,
  workoutTitle,
} from '../stats/blocks'
import { isCountedDuration } from '../stats/duration'
import { exercisesDoneCount } from '../stats/exercisesDone'
import { localDay } from '../stats/localDay'
import { canRate, effortWord, longDay } from '../stats/progress'
import type { Schedule, SessionRow } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { Collapsible, chevronClass, collapsibleTrigger } from '../ui/Collapsible'
import { Icon } from '../ui/Icon'
import { BlockCompare } from './BlockCompare'

interface WorkoutListProps {
  sessions: SessionRow[]
  schedule: Schedule
  /** Save a rating for a workout (the same call the rating sheet uses after Done). */
  onRate: (sessionId: number, effort: number | null) => void
}

/** "9 of 12 workouts · Hard 3.8 · 52 min", for the header of a block and for its accessible name. */

const summaryParts = (b: BlockGroup): string[] => [
  progress.blockDoneOf(b.done, b.planned),
  b.effortAvg === null
    ? progress.noEffort
    : progress.blockEffort(effortWord(Math.round(b.effortAvg)), b.effortAvg.toFixed(1)),
  b.medianMinutes === null ? progress.noLength : progress.blockMinutes(b.medianMinutes),
]

const BlockCard = ({
  block,
  open,
  onToggle,
  children,
}: {
  block: BlockGroup
  open: boolean
  onToggle: () => void
  children: JSX.Element
}): JSX.Element => {
  const id = `block-${block.key.replace(/[^A-Za-z0-9]/g, '-')}`
  const range = rangeLabel(block.from, block.to)
  const estimated = block.derived || !block.plannedKnown
  return (
    <Card>
      <h4 class="m-0">
        <button
          type="button"
          class="flex min-h-11 w-full items-start justify-between gap-3 px-4 py-3 text-left"
          aria-label={progress.blockAriaLabel(
            block.label,
            block.labelHasRange ? null : range,
            block.current,
            summaryParts(block),
            estimated,
          )}
          {...collapsibleTrigger(open, id)}
          onClick={onToggle}
        >
          <span class="flex min-w-0 flex-col gap-0.5">
            <span class="break-words text-row-title text-text-primary">
              {block.label}
              {!block.labelHasRange && ` · ${range}`}
              {block.current && (
                <span class="ml-2 text-caption text-accent-hover">{progress.current}</span>
              )}
            </span>
            <span class="break-words text-sm text-text-secondary">
              {progress.blockDoneOf(block.done, block.planned)}
              {block.effortAvg !== null &&
                ` · ${progress.effortOutOf5(effortWord(Math.round(block.effortAvg)), block.effortAvg.toFixed(1))}`}
              {block.medianMinutes !== null && ` · ${progress.blockMinutes(block.medianMinutes)}`}
            </span>
          </span>
          <Icon name="chevron" size={16} class={`mt-1 shrink-0 ${chevronClass(open)}`} />
        </button>
      </h4>
      <Collapsible open={open} id={id}>
        {children}
      </Collapsible>
    </Card>
  )
}

/** The workouts of one block, newest first: the latest 8, then "Show N more". Mounted on the block's first expand. */
const BlockRows = ({
  block,
  onRate,
}: {
  block: BlockGroup
  onRate: (s: SessionRow) => void
}): JSX.Element => {
  const [all, setAll] = useState(false)
  const newest = [...block.sessions].reverse()
  const hidden = all ? 0 : Math.max(0, newest.length - FIRST_WORKOUTS)
  const list = hidden > 0 ? newest.slice(0, FIRST_WORKOUTS) : newest
  return (
    <div class="flex flex-col px-4 pb-2">
      <ul class="flex flex-col divide-y divide-border">
        {block.sessions.length === 0 && (
          <li class="py-2 text-sm text-text-secondary">{progress.noWorkouts}</li>
        )}
        {list.map((s) => {
          const minutes = isCountedDuration(s.duration_seconds)
            ? Math.round(s.duration_seconds / 60)
            : null
          return (
            <li key={s.id} class="flex min-h-11 items-start justify-between gap-3 py-2">
              <div class="min-w-0">
                <p class="break-words text-sm text-text-primary">{workoutTitle(s.day)}</p>
                <p class="text-caption text-text-muted">
                  {longDay(localDay(s.logged_at))}
                  {minutes !== null ? ` · ${progress.blockMinutes(minutes)}` : ''}
                </p>
              </div>
              {s.effort !== null ? (
                <span class="shrink-0 text-sm text-text-secondary">
                  {progress.rated(effortWord(s.effort), s.effort)}
                </span>
              ) : canRate(s, Date.now()) ? (
                <Button
                  variant="secondary"
                  onClick={() => onRate(s)}
                  aria-label={progress.rateFor(s.day)}
                >
                  {progress.rate}
                </Button>
              ) : (
                <span class="shrink-0 text-caption text-text-muted">{progress.notRated}</span>
              )}
            </li>
          )
        })}
      </ul>
      {hidden > 0 && (
        <Button variant="ghost" class="mt-1" onClick={() => setAll(true)}>
          {progress.showMore(hidden)}
        </Button>
      )}
    </div>
  )
}

/** Your workouts: the current block's list, open, and a table that compares every block (the older ones live there). */
export const WorkoutList = ({ sessions, schedule, onRate }: WorkoutListProps): JSX.Element => {
  const blocks = useMemo(() => groupSessionsIntoBlocks(sessions, schedule), [sessions, schedule])
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(blocks.filter((b) => b.current).map((b) => b.key)),
  )
  const toggle = (key: string): void => {
    const next = new Set(open)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    setOpen(next)
  }

  const rate = (s: SessionRow): void => {
    const done = exercisesDoneCount(s) ?? 0
    const planned = schedule.days.find((d) => d.title === s.day)?.exercises.length ?? done
    openSheet('effort', {
      sessionId: s.id,
      summary: {
        label: s.day,
        minutes: isCountedDuration(s.duration_seconds) ? Math.round(s.duration_seconds / 60) : 0,
        done,
        total: Math.max(planned, done),
      },
      onRate,
    })
  }

  const only = blocks.length === 1 && blocks[0]?.current ? blocks[0] : null

  return (
    <section aria-labelledby="workouts-heading" class="flex flex-col gap-3">
      <h3 id="workouts-heading" class="text-row-title text-text-primary">
        {progress.historyTitle}
      </h3>
      {only && <p class="text-sm text-text-secondary">{progress.firstInProgress(only.done)}</p>}
      <BlockCompare blocks={blocks} />
      <ul class="flex flex-col gap-3">
        {blocks
          .filter((b) => b.current)
          .map((b) => (
            <li key={b.key}>
              <BlockCard block={b} open={open.has(b.key)} onToggle={() => toggle(b.key)}>
                <BlockRows block={b} onRate={rate} />
              </BlockCard>
            </li>
          ))}
      </ul>
    </section>
  )
}

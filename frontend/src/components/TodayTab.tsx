import type { JSX } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { ToastApi } from '../hooks/useToast'
import * as workout from '../i18n/en/workout'
import { recommendedDay } from '../stats/recommendedDay'
import type { Schedule, SessionRow } from '../types'
import { Button } from '../ui/Button'
import { Card } from '../ui/Card'
import { blockLabel } from '../utils/blockLabel'
import { isNewBlock, markBlockSeen, takeSwipeHint } from '../utils/blockSeen'
import { localToday } from '../utils/dates'
import { withTransition } from '../utils/motion'
import type { WeekAdjustment } from '../utils/weekAdjust'
import { blockWeek, currentDeload } from '../utils/weekPlan'
import { BlockWeekLine } from './BlockWeekLine'
import { DayCard, WORKOUT_CARD_TRANSITION_NAME } from './DayCard'
import { WhatChangedCard } from './WhatChangedCard'

interface TodayTabProps {
  schedule: Schedule
  sessions: SessionRow[]
  sessionsReady: boolean
  sessionsFailed: boolean
  log: Record<string, number>
  logLastDone: Record<string, string>
  storageKey: string
  /** How the sets of `weekDay`'s week were adjusted from the week before; said under the week line. Default: none. */
  weekAdjustment?: WeekAdjustment
  /** The day the block's week is read for: the running workout's start day, else today (`useAppData`). */
  weekDay: string
  planConfirmed: boolean
  activeDay: number | null
  saving: boolean
  onStart: (idx: number) => void
  onReset: (idx: number) => void
  onDone: (idx: number) => void
  onRestStart: (rest: string, exerciseKey: string) => void
  onRestCancel: (exerciseKey: string) => void
  /** A short message with an optional Undo (a swipe confirmed sets). */
  onNotice?: ToastApi['flash'] | undefined
  onSeePlan: () => void
  /** The saved plan before sign-in is confirmed: nothing is written to the device yet. */
  readOnly: boolean
}

/** The banner shown once, the first time a new block is open. */
const NewBlockBanner = ({
  title,
  onSeePlan,
}: {
  title: string
  onSeePlan: () => void
}): JSX.Element | null => {
  const [announce, setAnnounce] = useState(false)
  useEffect(() => {
    setAnnounce(isNewBlock(title))
  }, [title])
  if (!announce) return null
  const close = (): void => {
    markBlockSeen(title)
    setAnnounce(false)
  }
  return (
    <Card class="flex flex-col gap-3 border-accent p-4">
      <div>
        <h2 class="text-base font-semibold text-text-primary">{workout.newBlockTitle}</h2>
        <p class="mt-0.5 text-sm text-text-secondary">{workout.newBlockBody(blockLabel(title))}</p>
      </div>
      <div class="flex gap-2">
        <Button
          onClick={() => {
            close()
            onSeePlan()
          }}
        >
          {workout.newBlockSeePlan}
        </Button>
        <Button variant="ghost" onClick={close}>
          {workout.newBlockDismiss}
        </Button>
      </div>
    </Card>
  )
}

/** A stand-in the height of the hero card, so the page does not jump when the history arrives. */
const HeroSkeleton = (): JSX.Element => (
  <div
    data-testid="hero-skeleton"
    class="h-60 animate-pulse rounded-card border border-border bg-surface-2"
    aria-hidden="true"
  />
)

/**
 * Today: the day in focus is always the first card (the recommended workout, or the one being
 * done once it is started) and the other workouts of the block follow it in cycle order as compact
 * rows. Starting a workout changes that one card in place and never reorders the rest. Until the
 * history is known nothing is recommended (the answer would flip): a skeleton holds the hero's
 * height and no Start can be pressed. After a failed load nothing is claimed either: every
 * workout is a plain row.
 */
export const TodayTab = (p: TodayTabProps): JSX.Element => {
  const known = p.sessionsReady || p.sessionsFailed
  const reco = useMemo(
    () => (p.sessionsReady ? recommendedDay(p.schedule, p.sessions, localToday()) : null),
    [p.sessionsReady, p.schedule, p.sessions],
  )
  // The hint (a line, and one calm peek of the first row) is for the first workout of a person.
  const [hint, setHint] = useState(false)
  const sessionCount = useRef(p.sessions.length)
  sessionCount.current = p.sessions.length
  useEffect(() => {
    if (p.activeDay === null) return
    // Taken once per person; someone who already has history needs no hint.
    const first = takeSwipeHint()
    setHint(first && sessionCount.current === 0)
  }, [p.activeDay])

  const first = p.activeDay ?? reco?.index ?? -1
  const rest = p.schedule.days.map((_, i) => i).filter((i) => i !== first)
  const order = first >= 0 ? [first, ...rest] : rest
  const waiting = p.activeDay === null && !known
  const startHint = !p.planConfirmed ? workout.updatingBlock : workout.loadingHistory
  // The week line, the sets and the suggested weight all read the week of one day (`weekDay`).
  const week = blockWeek(p.schedule, p.weekDay)
  // One object per schedule and day, so the cards' memoized rows do not change on every render.
  const load = useMemo(
    () => ({ blockFrom: p.schedule.from_date, deload: currentDeload(p.schedule, p.weekDay) }),
    [p.schedule, p.weekDay],
  )

  return (
    <>
      {!p.readOnly && <NewBlockBanner title={p.schedule.title} onSeePlan={p.onSeePlan} />}
      <WhatChangedCard schedule={p.schedule} readOnly={p.readOnly} />
      {week && (
        <Card class="flex flex-col gap-0.5 px-4 py-3">
          <BlockWeekLine week={week} adjustment={p.weekAdjustment ?? 'none'} />
        </Card>
      )}
      {waiting && <HeroSkeleton />}
      {order.map((idx) => {
        const day = p.schedule.days[idx]
        if (!day) return null
        return (
          <DayCard
            key={idx}
            day={day}
            dayIdx={idx}
            activeDay={p.activeDay}
            isRecommended={idx === reco?.index}
            hero={p.activeDay === null && idx === reco?.index}
            swipeHint={hint && p.activeDay === idx}
            log={p.log}
            logLastDone={p.logLastDone}
            logReady={p.sessionsReady}
            logFailed={p.sessionsFailed}
            startDisabled={!p.planConfirmed || !known}
            startHint={startHint}
            saving={p.saving}
            storageKey={p.storageKey}
            load={load}
            onStart={() => withTransition(() => p.onStart(idx), WORKOUT_CARD_TRANSITION_NAME)}
            onReset={() => p.onReset(idx)}
            onDone={() => p.onDone(idx)}
            onRestStart={p.onRestStart}
            onRestCancel={p.onRestCancel}
            onNotice={p.onNotice}
          />
        )
      })}
    </>
  )
}

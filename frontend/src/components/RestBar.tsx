import type { JSX } from 'preact'
import type { RestApi } from '../hooks/useRest'
import * as workout from '../i18n/en/workout'

const ADD_SECONDS = 15

const formatRest = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`

/**
 * The one pinned rest countdown. It sits above the workout TimerBar: both read their offsets from
 * CSS variables (`--bar-bottom` with the safe-area inset, `--timer-bar-h`, `--bar-gap`, defined
 * in index.css, which also documents the stack: timer, this bar, then the toast).
 */
export const RestBar = ({ rest }: { rest: RestApi }): JSX.Element | null => {
  if (rest.remaining === null) return null
  const percent = rest.total > 0 ? Math.min(100, (rest.remaining / rest.total) * 100) : 0
  return (
    <>
      <div
        role="timer"
        aria-live="off"
        data-done={rest.done ? 'true' : 'false'}
        class={`rest-bar fixed z-40 mx-auto flex max-w-md flex-col justify-center gap-2 rounded-card border-[1.5px] px-4 py-3 shadow-floating ${
          rest.done
            ? 'border-white/40 bg-success-strong text-white'
            : 'border-time/60 bg-surface-float text-text-primary'
        }`}
      >
        <div class="flex items-center gap-2">
          <div class="min-w-0 flex-1">
            {rest.done ? (
              <>
                <p class="text-xl font-bold leading-tight">{workout.restOver}</p>
                <p class="text-sm">{workout.restNext}</p>
              </>
            ) : (
              <>
                <p class="text-caption uppercase tracking-wide text-text-primary">
                  {workout.restLabel}
                </p>
                <p class="text-[1.75rem] font-semibold leading-8 tabular-nums">
                  {formatRest(rest.remaining)}
                </p>
              </>
            )}
          </div>
          {!rest.done && (
            <button
              type="button"
              onClick={() => rest.addTime(ADD_SECONDS)}
              class="min-h-11 rounded-full bg-white/15 px-4 text-sm font-semibold text-white active:bg-white/30 focus-visible:ring-2 focus-visible:ring-white"
            >
              {workout.restAdd(ADD_SECONDS)}
            </button>
          )}
          {rest.done ? (
            <button
              type="button"
              onClick={rest.dismiss}
              class="min-h-11 rounded-full bg-white px-4 text-sm font-semibold text-success-strong active:bg-white/80 focus-visible:ring-2 focus-visible:ring-white"
            >
              {workout.restDismiss}
            </button>
          ) : (
            <button
              type="button"
              onClick={rest.dismiss}
              class="min-h-11 rounded-full bg-white/15 px-4 text-sm font-semibold text-white active:bg-white/30 focus-visible:ring-2 focus-visible:ring-white"
            >
              {workout.restSkip}
            </button>
          )}
        </div>
        {!rest.done && (
          <div class="h-1.5 overflow-hidden rounded-pill bg-white/20">
            <div
              class="motion-rest-progress h-full w-full rounded-pill bg-time"
              style={{ transform: `scaleX(${percent / 100})` }}
            />
          </div>
        )}
      </div>
      {/* Announced once, when the rest ends; the ticking number stays out of any live region. */}
      <span role="status" class="sr-only">
        {rest.done ? workout.restOver : ''}
      </span>
    </>
  )
}

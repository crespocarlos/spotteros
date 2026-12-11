# Exercise card

The exercise card in a workout uses focus mode (chosen 2026-11-26 over an inline editor and an all-rows-open layout). This page describes what shipped.

## Behavior

- **Focus mode.** One compact row per exercise; only the open one shows circles and the value pill. The first exercise not done opens at Start. Finishing it opens the next (`utils/cardFocus.ts`). A tap on a collapsed row opens it and closes the other; a tap on the open one closes it; undoing a done exercise reopens it. Auto-advance scrolls only if the opened row would be off screen.
- **Value pill and editor.** The pill (`67.5 kg × 8`, `8 reps`, `Add kg · 8 reps`, `45 s`) sits on its own line, right-aligned. It opens the `setEditor` sheet: weight and reps (or seconds) steppers, the suggested weight and why, target, last time, Done (`SetEditorSheet`, one lazy chunk with `SetsPanel`).
- **Suggested weight.** For a weight-and-reps exercise with history, the pill and the steppers start at the suggested weight and reps instead of last time's, and a caption line under the pill says why: `+2.5 kg: you hit 8 reps on every set, now aim for 6`, `Same weight: aim for 8 reps`, `Deload: 90%`, `Back to 62.5 kg after the deload`. The pill's reps are the ones the line aims for; the line goes away once the person changes the weight or the reps. `suggestLoad` (`utils/progression.ts`, pure, computed once per exercise in `DayCard`) applies double progression to last time's sets of the exercise's own key (a swapped slot reads the swapped exercise): the heaviest weight logged is the working weight; every set at it on the top of the rep range moves it up one step (2.5 kg, or the next 5 lb mark) and aims for the bottom; a set below the bottom keeps it and aims for the bottom; otherwise it stays and aims for the top. A miss never lowers it: `last_sets` gives one workout, so two misses in a row cannot be seen, and the coach already rotates a stalled exercise. In a deload week (`currentDeload` in `utils/weekPlan.ts`, read for the same day as the week's sets: the running workout's start day, else today, `weekDay` from `useAppData`) it is the working weight times the week's `load_multiplier`, rounded down to a plate mark (`floorToPlate` in `utils/units.ts`), and not cut again when last time was already in the lighter weeks. After a deload, a rule of thumb, since the app cannot read an earlier block's week plan: when last time fell in the two weeks before this block began and was lighter than the heaviest weight of the three workouts before it (`loadRecentSets`: the newest 30 sets of each such exercise, one request each, in the same wait as last time), the weight goes back to that heavier one, aiming as for the same weight on the sets of the workout that held it (the bottom after a set below it, else the top). Today's and Plan's week lines read the same `weekDay`; Plan's "Day N of M" stays on today. A last time whose day is unknown never skips a deload cut and never restores. No history, no rep target, bodyweight and holds: no suggestion, and the controls start as before. Logging is unchanged: the person confirms the numbers that are stored.
- **Weight unit.** Weights show and are typed in the person's unit (`useWeightUnit`, set in Settings): `148.8 lb × 8`, `Add lb · 8 reps`. The draft and the saved sets stay in kilograms (`weight_kg`); `utils/units.ts` converts at display and back. Pounds show to 0.1 lb, so any weight typed to 0.1 lb comes back unchanged. The kilogram stepper moves 2.5 kg; the pound stepper moves to the next 5 lb mark (132.3 lb steps to 135 or 130).
- **Swipe.** Right to left confirms every unconfirmed set with the pill's numbers, starts the rest once, completes the exercise and shows "N sets confirmed" with Undo (8 s). Left to right unconfirms exactly the sets that swipe confirmed (`<rowKey>::swp` in the on-device draft, never sent). Undo restores the row from before the swipe.
- **Sequential sets.** Only the next unconfirmed circle can be tapped; later ones are `aria-disabled` and a tap blinks the next circle. A tap on a confirmed circle takes it and every set after it back, so confirmed sets are always a prefix. Clearing more than one set shows "N sets cleared" with Undo (8 s). `payloadSets` numbers the sets sent 1..n; a draft with a hole is moved to the front.
- **Floating bars.** The page keeps `workout-active-pad` at its end and `:root:has(.workout-active-pad)` sets `scroll-padding-bottom` to the same stack, so a scrolled-to control stops above the pills.

The swipe is the only "complete everything" gesture and is not reachable by keyboard; per-set circles are.

## Sets adjusted from last week

The card's set count can move by one set from how the week before went (`utils/weekAdjust.ts`), applied on read after the week's `sets_multiplier` and the swaps; the saved block never changes. It reads only last week's logged workouts of this block: the effort rating and the exercises started or completed (`exercisesDoneCount` in `stats/exercisesDone.ts`: `exercises_done`, where an exercise counts once it is completed or has a confirmed set). Until the history has loaded there is no adjustment.

| Last week | This week | Line under "Week N of M" on Today and Plan |
|---|---|---|
| More than half the workouts rated Hard or Max | One set fewer on every exercise with 3 or more sets (never below 2) | "…Last week felt hard." |
| Under 70% of the planned exercises started or completed | the same | "…Last week, some exercises were left undone." |
| Every workout rated Easy or Light (the coach's `effort.low`) and every planned exercise started or completed | One more set on the first exercise of each workout | "…Last week felt easy." |
| Anything else, week 1, a deload week, or fewer than 2 workouts | No change | none |

The thresholds are `WEEK_ADJUST`; the words are `WEEK_ADJUST_LINE` in `constants/copy.ts`. Swap options change with their slot. Rating a workout of last week later can change this week's sets outside a workout. A running workout keeps the week it started in and the adjustment of its Start, stored in its `::active` record (`adjustment`; a record without one reads as none), so a reload or a rating never changes its sets. The weight suggestion is not touched, and the statistics count only logged sets, never the adjusted plan.

## The grid

| Part | Rule |
|---|---|
| Row padding | `py-card-y`, `px-card-x` |
| Columns | `[title block 1fr \| How to 3rem]` |
| Line 1 | name, `text-card-title`, wraps to any number of lines, never truncated |
| How to | absolute 44 px button, text right edge on the right content edge, baseline on the title's first-line baseline; adds no height |
| Line 2 (meta) | 4 px under the name, same left edge: prescription then `0/4` with a dot per set (role `img`, label "2 of 4 sets done"). Done: a check, then the prescription |
| Open | circles (44 px hit areas, wrap), then the pill on its own line at the right |
| Hit areas | none overlap |

`e2e/exercise-card.spec.ts` asserts the grid per width, kind (weight and reps, bodyweight, hold) and state: aligned left edges and baselines, no clipping or truncation, 44 px targets, 12 px text, no overlapping hit areas. Not-yet circles need 3:1 contrast against the card.

# Progress tab audit

Written before the rebuild (group 5, task 33), from the tab as it stood: three sub-tabs, History,
Charts and Exercises, behind a pill bar. Sources: the code (`HistoryTab`, `ChartsTab`,
`ExercisesTab`, `StatsCharts`), `ANALYTICS-AUDIT.md` and `UX-AUDIT.md` of the production-readiness
audit, and the owner's feedback of 2026-11-26 (the tab was neglected in the design rounds). Numbers
for a phone are for a 390 px wide screen. What I could not check without a phone is listed at the end.

## What each part answered

| Part (before) | Question it was meant to answer | Did it? |
|---|---|---|
| History: totals and streak | Am I consistent? | Partly. "Total workouts" and a streak, but no this-week number, nothing against the plan. |
| History: month calendar | Which days did I train? | Yes for the month, but colour only (a filled cell), no text alternative, English-only M T W labels, "today" frozen at mount. |
| History: 6-month heatmap | Is my year consistent? | Colour only, 2 workouts a day look like 1, no text, no counts. |
| (missing) | What did I do, and how did it feel? | A workout list did not exist although every row had the data. |
| Charts: typical length per month | Are my workouts getting longer? | Mixed UTC and local months, plotted empty months as 0, hid a one-workout answer behind "5 workouts". |
| Charts: duration trend | Same | Included zeros and forgotten timers, no planned line, so no way to tell "long" from "as planned". |
| Charts: effort trend | Is training too hard or too easy? | Raw ratings with gaps for every unrated workout; the coach reads an average of the last 4 against 2.5 and 4.3 and the chart showed none of that. |
| Exercises: top exercises | What do I do most? | Counted what a workout ticked; a plan echo, and not actionable. |
| Exercises: time per exercise | Which exercise is slow? | Gap between ticks, so it measured rests, calls and pauses (audit P1.6). Misleading. |
| Exercises: muscle distribution | Do I train everything? | Counted exercises, not hard sets, with no target to compare to. |
| (missing) | Am I getting stronger? | Not answerable: no weights or reps were stored. Now they are (migration 005). |

## What a friend sees

A friend with **2 workouts**: History shows "2 total workouts" and a streak of 0 that says nothing
about why. Charts say "Not enough data yet (2 / 5 workouts)" for all three charts, with no hint of
what to do. Exercises show two lists of the same few exercises. Every screen looks broken or empty
rather than new.

A friend with **40 workouts**: History is the same two numbers and a calendar; there is no way to
find the workout from Tuesday, rate one, or see how the week went. Charts plot 30 points as a
canvas squeezed to 342 px; the duration and effort lines are dots in noise. Exercises list ten
rows of the same bar. Nothing says what to do next.

## Empty, loading and error states

- Loading and error (Group 3): a skeleton while the history loads, "Couldn't load your history"
  with Retry, and the stats keep showing when only a refresh failed. Kept as they are. New: the
  sets (for the strength charts) load after the tab opens; while they load a chart-shaped skeleton
  holds the place, and if they fail the two set charts say "Couldn't load your sets." with Retry
  while every other chart stays. A failure is routed through `handleFailure` like any read.
- Empty: "Not enough data yet" with no number is not honest. Each chart now says what it needs and
  how many workouts are missing ("Log 2 more workouts to see this chart (1 of 3 so far)"), and
  what to do (rate a workout; tap the set circles).

## Hierarchy

Before: the first thing on the tab was a pill bar, then two big numbers. Nothing answered the first
question a person has ("how is this week going?"). Now the top is a summary card (this week against
the plan's days, the streak in weeks, the last workout, personal records of the last 30 days), then
a sticky tab bar (History, Charts, Exercises) that stays reachable while a long chart tab scrolls.
Each tab is cards with the same radius, border and spacing as Today and Plan (`Card`, `p-4`, the
section gap token), and each chart card leads with a plain-language title and one sentence that is
the answer ("You trained 3 of 3 planned days this week"), then the picture, then a line that says
what to tap.

## Chart readability at 390 px

Before: Chart.js canvases scaled to the card (about 342 px), with a 180 px maximum height that
clipped or stretched them, tick text 10 px (about 3.8:1), tooltips on hover (a tap on iOS is a
click emulation, and a bar tooltip could sit outside the sheet).

Now: SVG at real pixels, never scaled. A column is 44 px wide (a bar, a point, a week), the plot
scrolls sideways inside its card when it is wider than the phone (12 weeks is 528 px) and starts
scrolled to the newest, and the y axis stays fixed on the left. Labels are 12 px (the app minimum)
in `text-muted` (5.7:1 on the card). Value labels are written above the bars, so most values never
need a tap. Tap a column for the sentence ("Week of 16 Nov: 3 of 3 planned workouts") in a readout
under the chart; tap it again to clear it; arrow keys move between columns.

## Label sizes, tap targets, colour, motion

- Text: every chart label is 12 px or more (tested). Body copy 14 to 15 px.
- Targets: one 44 px wide, 44 px minimum high button per column; the muscle rows are 44 px; the
  tab bar, the month arrows, Rate effort and the week arrows are 44 px.
- Colour is never the only signal: a solid bar met the plan and an outlined one did not; the plan
  is a dashed line with its label; bands carry their words ("Easy: coach adds sets"); a personal
  record is a star and the letters PR; the muscle rows end in "low", "in range" or "high"; calendar
  days that were trained have a dot as well as a fill; the heatmap has a sentence under it with the
  count and the busiest month, because 11 px squares cannot carry more.
- Contrast: marks use `accent-hover`, `success`, `warning`, `danger-soft`, all above 3:1 on the card
  and on the selected-column track; text uses the three text tokens, all above 4.5:1 on both. The
  grid is deliberately quiet (`--color-grid`, 1.7:1) because every value is also written out.
  `charts/charts.test.ts` computes all of it from `index.css` with the helper `theme.test.ts` uses.
- Motion: bars grow from their base (`scaleY` and opacity), everything else fades in, once, in the
  slow token; selecting a column replays nothing. Only transform and opacity; the reduced-motion
  block removes it (tested).
- Screen readers: each chart is `role="img"` with a title and a description, a visually hidden
  table with every value, and its columns are real buttons with the sentence as their name.

## What was cut, and why

Only analytics that change what a person does stay.

| Cut | Why | Replaced by |
|---|---|---|
| Typical length per month | Averages hide the answer; mixed UTC and local months; empty months as 0 | "How long your workouts take", per workout, against the planned minutes |
| Top exercises | A count of what was done says nothing to act on | Personal bests with records |
| Time per exercise | Measures pauses, not exercises (audit P1.6); misleading | Nothing: needs set timestamps to be true |
| Muscle distribution by exercise count | Not hard sets, no target | "Hard sets per muscle group" against the coach's weekly range |
| Total workouts as a headline | A running total only goes up | This week against the plan, and the streak in weeks |

Kept and improved: the month calendar and the 6-month heatmap (now with text, shape cues and counts),
the streak (weeks that met the plan, the one definition), the effort trend (now the coach's thresholds
as bands, rated workouts only, a takeaway in the coach's words).

## The questions the new tab answers

| Tab | Question | Needs |
|---|---|---|
| Summary | How is this week going? Am I keeping the streak? When did I last train? Did I set records? | 1 workout (records need sets) |
| History | What did I do and how did it feel? Which days did I train? | 1 workout |
| Charts: workouts per week | Am I training as often as planned? | 1 workout |
| Charts: how hard it felt | Is the plan too hard or too easy for me? | 3 rated workouts |
| Charts: how long it takes | Do my workouts fit the time I planned? | 3 workouts with a timer |
| Charts: weight lifted | Am I doing more work over time, and was the deload lighter? | 3 workouts with sets |
| Charts: hard sets per muscle | Which muscle groups are under or over the coach's range this week? | 1 workout with sets |
| Exercises | Is each lift going up? Where are my records? | 1 workout with sets (a trend needs 2) |

## Workout list by block

Owner feedback: "Your workouts" mixed every block (workouts 1, 3, 2, 1, 3 of different blocks one after
another), and cut a long title with an ellipsis. Now the list is per block:

- The block is a card whose header is a 44 px button (`aria-expanded`, inside an `h4`): "Block 3 · 16 Nov
  – 13 Dec", then "6 of 16 workouts · Hard 3.8/5 · 58 min" (average effort; median minutes, a length of 0
  or above 6 hours left out). The current block is open and an
  open block lists its latest 8 workouts and a ghost "Show N more" (12 workouts: "Show 4 more"). A workout row wraps its title and ends with the effort,
  "Rate effort" within 24 hours, or "Not rated". The leading day number of a legacy title ("2 - Lower
  body") is dropped.
- "Compare blocks" is a small table above the card: blocks with done of planned,
  effort and minutes. It shows only with two blocks or more; with one block the list says "Your first
  block is in progress: 1 workout so far."
- Owner decision after seeing 12+ cards: the list shows ONLY the current block (open, latest 8 workouts
  and "Show N more"). Older blocks are rows of "Compare blocks" (newest five, then an "All blocks (N)"
  toggle, 44 px, back to "Show the last 5 blocks"); their workouts are not listed individually.
- Membership is `stats/blocks.ts` (header comment): `block_id`; the current schedule; then, for a session
  without an id, a numbered title (`/^Workout \d+$/`) IS the block, however large the gap; only titles
  that can be reused ("Starter plan", none) are cut into runs at a 10-day gap (28 days when untitled).
  Labels are unique: a repeated label gets its date range. A block's dates are its first to last workout
  (the schedule's for the current one), so a paused block spans months, correctly.
- Planned workouts: the schedule's non-bonus days times its weeks for the current block, else the median
  workouts per week times the block's ACTIVE weeks (weeks with a workout, at most 4; never below what was
  done). The accessible name says "estimated" for every block whose plan is not known.
- Real-data lesson: the first version split on a 10-day gap for every title. The owner's real history
  (55+ sessions) paused training inside blocks 20 to 26, so each appeared twice, and the list grew to 12+
  cards. The coach stamps `Workout N` (N rises by one per block, never reused) on every session, so the
  title is the identity and the gap rule must not apply to it. Test fixtures must include a paused block
  (`long-history` persona in e2e, `numbered titles are the block identity` in `blocks.test.ts`).
- Known limit: a block of sessions all logged under one reusable title with no gap of 10 days stays one
  block, and two such blocks that share a title with a shorter gap merge.

## Known limits

- Muscle names for the sets chart come from the current block (`muscle_groups` on its exercises). Sets
  of an exercise the current block does not have are counted nowhere and the chart says how many.
- The deload week shaded is the current block's (days 22 to 28). Earlier blocks' deload weeks are not
  stored with the sessions, so they are not shaded.
- Estimated one-rep max uses sets of 1 to 12 reps with a weight; bodyweight sets add nothing to it or
  to the weight lifted.
- The coach bands in the chart follow the person's experience and goal when the profile is loaded,
  and the intermediate bands otherwise.

## Not verifiable without a phone

Scroll feel of the plot (momentum, edge bounce), the 60 fps of the bar growth, the sticky tab bar
under the iOS notch and the dynamic toolbar, VoiceOver and TalkBack reading of the chart buttons and
tables, and the real contrast of the tokens on an OLED at low brightness. Everything else here is
covered by `npm run test:frontend` and `npm run test:ui`.

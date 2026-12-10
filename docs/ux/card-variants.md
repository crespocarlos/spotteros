# Exercise card: decision record

**Decided 2026-11-26: variant B (focus mode) with variant C's editor.** Three layouts (A inline editor, B focus mode, C editor sheet) were prototyped against the old card on `feat/card-prototypes`. The owner chose B's card and C's reps and weight configuration, "just be careful about alignment". The prototype scaffolding (`?card=` switch, `cardVariant.ts`, A and C layouts, the round check, `ControlsRow`) is deleted.

## What shipped

- **Focus mode.** One compact row per exercise; only the open one shows circles and the value pill. The first exercise not done opens at Start. Finishing it opens the next still to do (`utils/cardFocus.ts`). A tap on a collapsed row opens it and closes the other; a tap on the open one closes it; undoing a done exercise reopens it. Auto-advance scrolls the page only if the opened row would be off screen (smooth, instant under reduced motion). A card that closes with the keyboard focus inside keeps the focus on its own header.
- **Value pill and editor.** The pill (`67.5 kg × 8`, `8 reps`, `Add kg · 8 reps`, `45 s`) is on its own line, right-aligned, 28 px drawn in a 44 px hit area. It opens the `setEditor` bottom sheet: 56 px weight and reps (or seconds) steppers, target, last time, Done (`SetEditorSheet`, one lazy chunk with `SetsPanel`).
- **Swipe.** Right to left confirms every unconfirmed set with the pill's numbers, starts the rest once, completes the exercise and shows the toast "N sets confirmed" with Undo (8 s). Left to right unconfirms exactly the sets that swipe confirmed and keeps hand-confirmed ones (`<rowKey>::swp` in the on-device draft, never sent; `log_session` payload unchanged). Undo takes the same sets back, cancels the rest and restores the open row from before the swipe. A tap on a set removes it from the record.
- **No overlap with the floating bars.** The page keeps `workout-active-pad` (timer pill, rest bar and gaps) at its end, and `:root:has(.workout-active-pad)` sets `scroll-padding-bottom` to the same stack, so a control the page scrolls to stops above the pills (asserted in `e2e/exercise-card.spec.ts`).

## The grid (collapsed and open rows)

| Part | Rule |
|---|---|
| Row padding | 12 px above and below, 16 px left and right (`py-card-y`, `px-card-x`) |
| Columns | `[title block 1fr \| How to 3rem]`, 12 px apart |
| Line 1 | name, 14 px semibold, line box 17.5 px (`text-card-title`), wraps to any number of lines, never truncated or clamped |
| How to | absolute 44 px button (68 px wide), text right edge on the right content edge, text baseline on the title's first-line baseline; adds no height |
| Line 2 (meta) | 12 px, 4 px under the name, same left edge: prescription then `0/4` with a dot per set (up to 5; role `img`, label "2 of 4 sets done"). Done: a check at the left edge, then the prescription. Open or preview: prescription and rest |
| Open | circles (drawn circle on the left edge, 44 px hit areas, wrap), then the pill on its own line at the right: no layout depends on the length of the weight text |
| Hit areas | none overlap; the name block reaches up to the card's top edge (`-mt-3 pt-3`) to be 44 px |

Asserted per width (320, 360, 375, 390, 412), kind (weight and reps, bodyweight, hold) and state (collapsed, open, done, done-open), with the longest bank name: left edges of title, meta and circles within 1 px, baselines within 2 px, How to at the content edge, 4 px gap, 12 px above and at least 12 px below the last line, no clipping or truncation, 44 px targets, 12 px text, no overlapping hit areas.

## Numbers

8-exercise day, workout started, nothing confirmed: page height 1563 to 1591 px at 390 px and 1580 to 1591 px at 360 px (old card: 2377 and 2389; prototype B with one-line rows: 1444 and 1457). The rows grew by the meta line the owner asked for. Controls on screen: a collapsed row 2, the open one set count plus 3 (old card: 7 or more on every exercise).

## Sequential sets

Owner bug: on an open exercise with 4 sets, circle 4 could be confirmed without set 1, leaving a hole (4 confirmed, 1 to 3 not). `set_index` and "last time" read the sets in order, so the workout came out out of order or incomplete.

- Only the next set (the lowest not confirmed) is confirmed by a tap. The circles after it are not-yet: dashed grey border, muted number, `aria-disabled="true"` (still focusable, the name says "Set 3 of 4 for X, confirm set 2 first"). A tap on one confirms nothing and blinks the next circle (opacity only; under reduced motion it does not blink, a brighter border and fill stay for 0.7 s). The highlight stays inside the circle: a ring or a scale was clipped by the card's edge.
- The next circle has an indigo border and a tinted fill; confirmed ones are green. Same 36 px circle in a 44 px hit area in every state; nothing moves between states.
- A tap on a confirmed circle takes it and every set after it back, so the confirmed sets are always a prefix 1..k. With more than one set cleared, the message "N sets cleared" (8 s) has an Undo that puts exactly those sets back with their numbers (only while nothing was confirmed since). The last confirmed set undoes alone, without a message. Undoing cancels the rest it started.
- The swipe still confirms every remaining set (one rest) and the swipe back takes back exactly those. A hand tap ends or trims the swipe's record, so the swipe back cannot leave a gap either.
- A draft read from the device with a hole keeps every confirmed set and moves them to the front. `payloadSets` numbers the sets sent 1..n in order.
- Not-yet numbers read 3:1 or more against the card (asserted in `e2e/exercise-card.spec.ts`). The dashed border alone is lower and is not the only cue.

## Rejected

- **A** (inline editor under the circles): longest page of the three after C, and an editor that pushes the circles.
- **C** as a whole (all rows open): same height as A; only its editor was kept.
- **The old card** (round check, weight row): the check contradicted the swipe, "Weight and reps" overflowed at 320 px, seven controls per exercise.
- **Pill on the meta line**: its 44 px hit area would overlap "How to".
- **Known weakness**: the swipe is the only "complete everything" gesture and is not reachable by keyboard; per-set circles are.

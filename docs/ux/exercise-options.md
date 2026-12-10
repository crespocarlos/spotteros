# Exercise Feedback: decision record

(The file keeps its old name; the feature was called "Options" until it was renamed **Feedback**.)

Every exercise has one Feedback sheet (`exerciseOptions` in code, `components/ExerciseOptionsSheet.tsx`, a lazy chunk with its calls in `exerciseApi.ts`) with three actions: **Swap** it for the rest of the block, **Rate** it, or **Never again**. Settings has **Excluded exercises** (`ExcludedExercises`, in the same chunk). The rules behind them (tables, functions, the coach) are in [../coach.md](../coach.md) and [../rls.md](../rls.md).

## Entry points

| Where | How | Taps to the sheet |
|---|---|---|
| The open exercise of a workout in progress | "Feedback" with the speech-bubble icon, a 44 px ghost button on the line of the value pill, left of it (on a narrow screen with a heavy load the pill wraps under it) | 1 |
| Any other row (Today before Start, a closed row of the workout, a Plan row, a preview) | the speech-bubble icon, a 44 px button named "Feedback: <exercise>", right before "How to" at the right edge, centred on the name's first line: the two 44 px buttons touch and the icon is 12 px from the text (one 5.5rem column holds both, so the name has the rest) | 1 |
| The how-to of any row | "Feedback" beside "Close" at the bottom of the how-to; the Feedback sheet takes the how-to's place (one sheet, one history entry) | 2 |

The owner asked for an entry that is easy to find on every row. The Feedback column is on every row that has the plan actions, open or closed, so the name wraps the same in both states; on the open row the icon gives way to the word on the pill line. The icon's 44 px square ends where How to's hit area starts (How to's button begins at its text), so the two read as one group of actions and no two controls overlap: `e2e/exercise-card.spec.ts` checks the grid at every width, `e2e/exercise-options.spec.ts` the longest name at 360 px and the pair at 360, 375, 390 and 412 px (visible gap at most 12 px, both 44 x 44 and adjacent, the name clear of them; `exercise-options-pair-<width>.png`).

## The sheet, top to bottom

1. **Header**: "Feedback" in small capitals above the name, then "sets × reps"; on a swapped exercise, "Swapped from <name>" and "Undo swap".
2. **Swap for the rest of this block**: one card per stored alternative (up to four), each with the name, why it is offered ("Same movement" or "Same muscles", from the coach's `match`), equipment, its sets × reps (sized by its own role) and the muscles as chips. Same-movement options come first; one place is kept for a same-muscle option when one fits. Alternatives already on the day or excluded are hidden. A tap shows a spinner in the card, then the sheet closes, the plan reloads and the toast "Swapped for <name>" offers Undo. No model call.
3. **How was it?**: three large buttons (Good, OK, Not for me) in primary text with a text-muted edge (4.5:1 and 3:1 on the sheet, `theme.test.ts`). The tap saves (append-only); the reason chips (Hurts, No equipment, Too hard, Too easy, Don't like it, Unclear) and the note with its own Save appear after it (progressive disclosure). Each chip tap saves a new rating row.
4. **Never again**: a danger-edged row at the bottom (danger-soft text, a danger edge). It confirms inline: "<name> will be left out from your next block. This block keeps it unless you swap it." with **Swap it now** (primary: excludes, then moves the focus to the swap list), "Leave it out from my next block" and Cancel. Without an alternative only "Leave it out" (danger) and Cancel.

An exercise saved without an `id` (a block from before ids, such as a legacy "Workout N") is rated and excluded by the id its name maps to (`idForName` in `utils/exerciseKeys.ts`, the app's generated map). A name the map does not know disables Rate and Never again, with one line saying why.

## States

| State | What shows | Screenshot |
|---|---|---|
| Open row with Feedback | "Feedback" left of the value pill on the open row | `exercise-options-open-row` |
| Closed rows | the speech-bubble icon beside How to on every closed row of the workout | `exercise-options-closed-row` |
| Rows before Start, Plan rows | the same icon on the rows of the day card and of Plan | `exercise-options-preview-rows`, `exercise-options-plan-rows` |
| The longest name at 360 px | the name wraps in full, the icon and How to stay on its first line | `exercise-options-longest-closed`, `exercise-options-longest-open` |
| How-to with Feedback | Feedback and Close side by side at the end of the how-to | `exercise-options-howto` |
| Sheet / swap list | the header, four cards with their labels, the rating buttons, Never again | `exercise-options-swap-list`, `exercise-options-sheet` |
| Swapped row with Undo | "Swapped from <name>" under the meta line with a 44 px Undo; the circles and the pill follow the new exercise id; the toast "Swapped for <name>" with Undo | `exercise-options-swapped-row` |
| Rating with chips | the chosen button pressed, "Saved.", the six chips, the note | `exercise-options-rating` |
| *Hurts* | "<name> is left out from your next block." with Swap now (or "There is no other exercise to swap to in this block.") | `exercise-options-hurts` |
| Never again confirmation | the inline confirmation, Swap it now first | `exercise-options-never-again` |
| Swap disabled | "You have started this exercise. Undo its sets to swap it." in the warning colour, the cards disabled (a confirmed set, a swipe or a completion locks the slot; Undo on such a row says the same) | `exercise-options-swap-disabled` |
| Alternatives not ready | a block not yet given alternatives: "Alternatives aren't ready for this block yet." (no date is promised); Rate and Never again still work. A slot with none: "Nothing else fits this slot right now." (an unresolved name: "This exercise isn't in the coach's list, so it has no alternatives.") | `exercise-options-no-options`, `exercise-options-legacy-before` |
| Legacy block, after enrichment | the same sheet as a new block: "Same movement" and "Same muscles" cards | `exercise-options-legacy-after`, `exercise-options-legacy-after-muscles` |
| Legacy name the app does not know | "This exercise isn't in the coach's list, so it can't be rated or left out.", the buttons disabled; the swap section says "This exercise isn't in the coach's list, so it has no alternatives." | `exercise-options-legacy-unknown` |
| The server does not know it yet | `unknown_exercise` (a legacy block before enrichment and without a backfilled row): "You can rate this or leave it out once your plan gets its daily update." in neutral text (a status, not an alert) under the buttons; the chosen rating stays on screen, nothing is saved (Never again shows the same words at the top) | `exercise-options-legacy-refused` |
| Offline failure | "No connection. Nothing changed." at the top of the sheet; nothing else moves. Signed out, not enrolled and removed go through `handleFailure`; `stale_block` says "Your plan has changed. Loading the new one." and reloads | `exercise-options-offline` |
| Excluded exercises, empty | "No excluded exercises. To leave one out, open its Feedback and choose Never again." | `excluded-exercises-empty` |
| Excluded exercises, full | each by its stored name, why ("You chose Never again", "You said it hurts") and Restore; Restore says "<name> can come back from your next block." | `excluded-exercises-full` |

## Tap counts (asserted in `e2e/exercise-options.spec.ts`)

| Task | Taps | Budget |
|---|---|---|
| Feedback from any row (open, closed, before Start, Plan) | Feedback: 1 | 1 |
| Swap the open exercise of a workout | Feedback, an alternative: 2 | 2 |
| Rate a row | Feedback, Good / OK / Not for me: 2 | 2 |
| Never again, from the sheet | Never again, Swap it now (or Leave it out): 2 | 2 |
| Undo a swap | Undo on the row or in the toast: 1 | |
| Restore an excluded exercise | avatar, Excluded exercises, Restore: 3 | |

## Decisions

- "Feedback", not "Options": the owner's word, and it says what the sheet is for. One term everywhere (rows, how-to, Settings, docs).
- The swap list comes first: it is the action a person reaches for in the gym. Rating sits in the middle, Never again last, at thumb reach.
- Never again applies from the next block and says so before it happens; "Swap it now" is primary so the exercise also leaves the current block in one more tap.
- A swap is per slot for the rest of the block and never an exclusion; the next block chooses afresh.
- Each alternative says why it is offered instead of "Closest match" on the first: the list now reaches other patterns for the same muscle.
- Muscles show as chips with the bank's hyphen read as a space ("Front Delts").
- The how-to's Feedback replaces the how-to in the same sheet instead of closing and reopening: no flicker and one history entry, so Back closes it.

## Producing the screenshots

```bash
npx playwright install chromium webkit   # once
npm run test:e2e:update                  # every spec; or:
npm run test:e2e -- e2e/exercise-options.spec.ts
```

They land in `e2e/screenshots/<project>/` for `iphone-se`, `iphone-14`, `pixel-7` and `small-android` (git-ignored review artefacts, not baselines). Every state also passes `expectSmallScreenReady`, `expectNoClipping` and `expectTextMin(12)`.

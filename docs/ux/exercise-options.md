# Exercise Feedback

The file keeps its old name: the feature was called "Options" before it was renamed Feedback.

Every exercise has one Feedback sheet (`exerciseOptions` in code, `components/ExerciseOptionsSheet.tsx`, a lazy chunk with its calls in `exerciseApi.ts`) with three actions: Swap it for the rest of the block, Rate it, or Never again. Settings has Excluded exercises (`ExcludedExercises`, same chunk). Tables and functions: [../rls.md](../rls.md). The coach side: [../coach.md](../coach.md). Tap counts: [information-architecture.md](information-architecture.md).

## Entry points

| Where | How |
|---|---|
| The open exercise of a workout in progress | "Feedback" with the speech-bubble icon, a 44 px button left of the value pill |
| Any other row (Today before Start, a closed row, a Plan row, a preview) | the speech-bubble icon, a 44 px button named "Feedback: <exercise>", right before "How to" |
| The how-to of any row | "Feedback" beside "Close". It replaces the how-to in the same sheet (one history entry) |

The two 44 px buttons beside the name touch and do not overlap. `e2e/exercise-card.spec.ts` and `e2e/exercise-options.spec.ts` check the grid and the longest name at the phone widths.

## The sheet

1. Header: "Feedback" above the name and "sets × reps". A swapped exercise adds "Swapped from <name>" and "Undo swap".
2. Swap for the rest of this block: one card per stored alternative (up to four) with why it is offered ("Same movement" or "Same muscles", from the coach's `match`), equipment, sets × reps and muscle chips. Same-movement options come first. Alternatives already on the day or excluded are hidden. A tap swaps, closes the sheet, reloads the plan and shows "Swapped for <name>" with Undo. No model call.
3. How was it?: Good, OK, Not for me. The tap saves (append-only). Reason chips (Hurts, No equipment, Too hard, Too easy, Don't like it, Unclear) and a note follow; each chip tap saves a new rating row.
4. Never again: confirms inline. "<name> will be left out from your next block. This block keeps it unless you swap it." with "Swap it now" (excludes, then focuses the swap list), "Leave it out from my next block" and Cancel. With no alternative: only "Leave it out" and Cancel.

A block saved without an `id` is rated and excluded by the id its name maps to (`idForName` in `utils/exerciseKeys.ts`). A name the map does not know disables Rate and Never again with one line saying why.

## Special states

- Swap disabled: "You have started this exercise. Undo its sets to swap it." A confirmed set, a swipe or a completion locks the slot.
- A block not yet given alternatives: "Alternatives aren't ready for this block yet." A slot with none: "Nothing else fits this slot right now." Rate and Never again still work.
- `unknown_exercise` from the server (legacy block before enrichment): "You can rate this or leave it out once your plan gets its daily update." in neutral text. Nothing is saved.
- Offline: "No connection. Nothing changed." Signed out, not enrolled and removed go through `handleFailure`. `stale_block` says "Your plan has changed. Loading the new one." and reloads.
- Rating Hurts also excludes: "<name> is left out from your next block." with Swap now.
- Excluded exercises lists each by its stored name with the reason ("You chose Never again", "You said it hurts") and Restore ("<name> can come back from your next block"). Empty: "No excluded exercises. To leave one out, open its Feedback and choose Never again."

## Decisions

- "Feedback", not "Options": one term on every surface.
- Swap comes first, as the action a person reaches for in the gym; Never again is last.
- Never again applies from the next block and says so. A swap is per slot for the rest of the block and never an exclusion.
- Each alternative says why it is offered; the list can reach other patterns for the same muscle.

## Screenshots

`npm run test:e2e:update` or `npm run test:e2e -- e2e/exercise-options.spec.ts` writes every state to `e2e/screenshots/<project>/` (git-ignored, not baselines). Setup: [../e2e.md](../e2e.md).

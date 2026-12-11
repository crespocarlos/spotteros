# Information architecture

Three tabs, one Settings sheet and one privacy page, all on hash routes. The route is the hash of the current history entry. A tab change replaces the entry (`replaceState`), so tabs add no Back step, a reload lands on the same tab, and an unknown hash is Today.

## Route map

| Route | Screen |
|---|---|
| `#/today` (default) | The week of the block, the recommended workout as a card, the other workouts as rows, the workout in progress |
| `#/plan` | Block name, day count, the week of the block, the coach's note and reasons, the weeks, every workout |
| `#/progress` | A summary, then History, Charts and Exercises behind a sticky tab bar |
| `#/privacy` | Privacy notice and medical disclaimer. Public: it opens signed out |

The end of a block on Today and Plan:

- On its last day the block is still running: Plan says "Day N of N".
- From the day after, Plan says "This block has ended" and "A new one is on its way"; Today shows nothing new.
- From 2 days after the last day (`stats/planOverdue.ts`), when no new block has arrived, Today carries one more card above the rest: "Your next block is late", with "Email support" when a support address is set (`components/PlanOverdueBody.tsx`). Plan's line under "This block has ended" becomes "The next one is late: see Today". Both need a schedule the server sent on the same local day (not the device copy served offline, nor an answer from an earlier day in an app left open), and neither shows during a workout or before sign-in is confirmed.
- Throughout, the workouts of the ended block stay on Today and can still be started.

The week of a running block on Today and Plan (`utils/weekPlan.ts`):

- Today carries a small card above the workouts, and Plan a line in its headline card: "Week 3 of 4". Neither shows before the block starts or after it ends.
- In a deload week both add one sentence: "Deload week: lighter on purpose, so you recover before the next block." The deload weeks are the block's `week_plan` entries of kind `deload`, else its `deload_weeks`, else the last week; Plan's week strip marks the same weeks.
- The workout shows that week's sets: each exercise's sets (and the number in its prescription, "4 × 6–8" becoming "3 × 6–8") times the week's `sets_multiplier`, rounded up with a floor of 1, as the coach rounds a deload. Applied on read, like a swap: the saved block keeps week 1's numbers. A running workout keeps the sets of the week it started in (its `::active` record), past midnight and past the block's last day. A block without `week_plan` shows its saved sets every week. A deload week's `load_multiplier` reaches the suggested weight the steppers start at ([card-variants.md](card-variants.md), "Suggested weight"); the deload sentence says the week is lighter. What is logged and counted stays what the person confirmed.
- Plan's "Coach's note" card holds the coach's note and the reasons stored with the block (`utils/coachLines.ts`). When the block has a `week_plan`, the coach's `deload_week` reason is left out here and on "What changed and why": blocks saved before the app applied the plan phrase it as a ratio still to apply ("do about 3 of every 5 sets"). With more than two lines, or more than 280 characters, it shows the first line and "Show all N" opens the rest. It is a lazy chunk kept in the offline copy (`CoachNoteBody`).
- Under the workouts, Plan ends with "What the coach used for this block" (only for a block that stores `inputs`) and "Ask for a new block". Each opens a sheet from the lazy `BlockRequestSheet` chunk ([coach.md](../coach.md), "Asking for a new block"). The first lists the profile answers the block was planned for, last block's workouts done and average effort, whether the coach or the standard planner chose the exercises, and the reason when the person asked for the block. The second offers an optional reason (Too hard, Too easy, Wrong equipment, Something else) and says how many requests are left of the limit `block_request_status()` reports (2 in 30 days); "Ask for a new block" sends `request_new_block()`. Then, and whenever it is opened while that request is open, it says "Requested. Your new block usually arrives within a day." A refusal is worded by `blockRequestRefused` (`constants/copy.ts`) with that limit; with none left the button is off. The caption under "What the coach used" names the notes only for a block the model chose; for the standard planner it says the injuries were used as filters.

Not routes, because they must not survive a reload as a place:

- Sheets (coach brief, how-to, effort, End workout?, Settings, Ask for a new block, What the coach used) are one native dialog owned by the sheet host. Each open sheet owns one history entry, so Back closes it.
- The workout owns one history entry from Start. Back asks "End workout?" instead of leaving.
- Full pages (Preferences, Privacy) own one history entry while open (`usePageEntry`). Back returns to where the person was; Privacy returns to the tab Settings was opened from.

The tab bar shows only on the signed-in plan screens: not on sign-in, onboarding, the waiting screen or any blocked screen.

The header avatar opens Settings as identical rows (`ui/ListRow`): Preferences, Privacy, Export my data, Import workouts, Help and glossary, Sign out, Delete my account, version. Export, Import and Delete open the `account` sheet. Export offers the whole JSON document (`export_my_data()`) or the workouts as CSV, one row per set with kilograms and pounds, made in the browser from the sessions and sets the person reads. Import takes a Strong or Hevy CSV export (at most 5 MB), shows how many workouts and sets it holds and which exercises it does not recognise (their sets are left out), then writes them with `import_sessions()`; importing the same file again adds nothing. A Strong file does not record its unit, so Import waits until the person picks kilograms or pounds. File times are read in the person's stored time zone. "Remove workouts imported from Strong" (or Hevy) asks to confirm, then removes those workouts with `remove_imported_sessions()`, so a wrong import can be undone. Delete asks for the typed word `delete`.

## Tasks and their taps

Counted from launch, signed in; a task that needs an earlier state is counted from that state. Each is at most two taps. `App.navigation.test.tsx` walks every path and counts the taps; keep this table equal to its `TAPS` list by hand.

| Task | Taps | Path |
|---|---|---|
| start today's workout | 1 | Start on the "Next up" card |
| see what is next | 0 | the "Next up" card at the top of Today |
| log a workout | 2 | Start, Done. A swipe per exercise confirms all its sets with prefilled numbers, or one tap per set circle. Changing numbers is the pill, steppers and Done in the editor sheet. Opening a collapsed row is one more tap |
| rate effort | 1 | the effort sheet opens after Done; tap a face |
| see last session | 0 | each workout line on Today says when it was last done |
| see progress | 1 | Progress tab. Charts and lifts are one more tap on the sticky tab bar |
| read a chart | 1 (plus 1 per value) | Progress, Charts: the takeaway is in view; tap a column for its value |
| rate a past workout | 1 or 2 | Progress, History: Rate effort on a workout under 24 hours old, then a face |
| see why the block changed | 0 | the "What changed and why" card on Today for the first 14 days of a block, dismissed with Got it; afterwards 1, the "Coach's note" card on Plan |
| open the block plan | 1 | Plan tab |
| find an exercise's how-to | 2 | Show exercises on any workout, then How to. In a workout in progress: 1 |
| change a preference | 2 | avatar, Preferences |
| sign out | 2 | avatar, Sign out |

### Exercise Feedback

Counted from a workout in progress (sheet tasks from the open sheet). `e2e/exercise-options.spec.ts` asserts them. States: [exercise-options.md](exercise-options.md).

| Task | Taps | Path |
|---|---|---|
| open Feedback from any row | 1 | Feedback on the open exercise, or the speech-bubble icon on any other row |
| swap the open exercise | 2 | Feedback, an alternative. Undo on the row or the toast: 1 |
| rate an exercise, from the sheet | 1 | Good, OK or Not for me |
| never again, from the sheet | 2 | Never again, then Swap it now (or Leave it out from my next block) |
| restore an excluded exercise | 3 | avatar, Excluded exercises, Restore |

## First run

The tab bar is hidden throughout.

1. Sign-in: Google is 1 tap; email is the address, "Email me a code", then the code (the last digit submits; resend after 30 s).
2. Terms screen with the health question (below), then onboarding in four steps: About you, Schedule, Equipment (a preset, or categories and "Equipment to avoid"), Health and notes (all optional). Back returns one step (`useStepEntries`) and keeps the answers. A reload keeps the draft until the save succeeds.
3. Waiting screen until the first block is built. It polls by itself (5 s growing to 60 s, paused while the app is hidden) and keeps polling offline with "Can't reach the server, trying again". Actions: "Check again", "Edit my answers", "Sign out", "Email support".
4. Today.

A blocked address (not invited, removed, conflicting sign-in, unconfirmed email) lands on a screen with one next step and an "Email support" link when `VITE_SUPPORT_EMAIL` is set.

## Terms and invites

- Terms screen: a person on the list who has not accepted the current `TERMS_VERSION` sees "One thing before you start": the disclaimer, the health question (Yes or No, required), the notice's checkbox, a link to the notice, Continue. It comes before onboarding and again whenever the version changes (`accept_terms`).
- Health question: one yes/no question in the style of a pre-exercise screening (`HealthScreening`). "No" adds nothing. "Yes" never blocks: it shows "Check with a doctor before you start…" and a second checkbox, "I understand, and I will check with a doctor first.", which Continue then needs. The answer is not stored or sent; only the accepted terms version is. It is asked again only when the terms version changes.
- Invite code: on "This email address isn't on the list", "Have an invite code?" opens one field and Join. Wrong, used and expired codes say the same sentence. Five wrong tries an hour lock the person out for the hour.
- The disclaimer line stands beside every coach note: the Plan note, the "What changed and why" card and the day's brief.

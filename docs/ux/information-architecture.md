# Information architecture

The app is three tabs, one Settings sheet and one privacy page, all on hash routes. A route is the
hash of the current history entry: switching tabs replaces the entry (`replaceState`), so tabs never
add a Back step, a reload lands on the same tab, and an unknown hash is Today.

## Route map

| Route | Screen | Reached from |
|---|---|---|
| `#/today` (default) | Today: the recommended workout as a card, the other workouts as rows, the workout in progress | Tab bar, launch |
| `#/plan` | Plan: block name, day N of 28, days left, the coach's note, the four weeks, every workout | Tab bar |
| `#/progress` | Progress: a summary (this week against the plan, streak in weeks, last workout, personal records), then History, Charts and Exercises behind a sticky tab bar | Tab bar |
| `#/privacy` | Privacy notice and medical disclaimer: processors, what is stored and for how long, backups, export and delete, contact. Public: it opens signed out (the sign-in screen links to it) and from the terms screen | Settings sheet, sign-in, the terms screen |

Not routes, because they must not survive a reload as a place:

- **Sheets** (coach brief, how-to guidance, effort, End workout?, Settings) are one native dialog
  owned by the sheet host. Each open sheet owns one history entry, so Back closes it.
- **The workout** owns one history entry from Start; Back asks "End workout?" instead of leaving.
- **Full pages** (Preferences, Privacy) own one history entry while open, like a sheet: the page's Back button and the system Back both close the page and return to where the person was (`usePageEntry`); Privacy returns to the tab Settings was opened from ("Back to Plan"). Start on Today changes the card in focus in place (it stays the first card) and adds no tap, so the table below is unchanged. Preferences replaces the plan screen while it is open.

The tab bar (56 px plus the home-indicator inset) shows only on the signed-in plan screens: not on
sign-in, onboarding, the waiting screen or any blocked screen. The header avatar (the initial of the
person's name) opens Settings: Preferences, Privacy, Export my data, Help and glossary (opens the glossary below it), Sign out, Delete my account and the version, as identical 56 px rows (Export and Delete open the `account` sheet, a lazy chunk; Delete asks for the typed word `delete`) (`ui/ListRow`).

## The ten tasks and their taps

Taps are counted from launch with the app already signed in. A task that needs an earlier state
(rating effort needs a finished workout) is counted from that state. Each is at most two taps; a
`todo` row works today by the path shown and gets shorter or clearer in the named task.
`App.navigation.test.tsx` walks every path and checks this table.

| Task | Taps | Path | Status |
|---|---|---|---|
| start today's workout | 1 | Start on the "Next up" card | done |
| see what is next | 0 | the "Next up" card at the top of Today (exercise count, minutes, when it was last done) | done |
| log a workout | 2 | Start, Done (a swipe per exercise confirms all its sets with the prefilled numbers: one gesture; or one tap per set on the numbered circles of the open exercise, the weight and reps prefilled from last time; changing them is the pill, the stepper taps and Done in the editor sheet; tapping a collapsed row to open it is one more tap) | done |
| rate effort | 1 | the effort sheet opens by itself after Done; tap a face | done |
| see last session | 0 | each workout line on Today says when it was last done | done |
| see progress | 1 | Progress tab: the summary is on top, the workout list (by block: the current block open, older blocks one tap each, a Compare blocks table) , calendar and heatmap are the first tab, the charts and the lifts are one tap more on the sticky tab bar (the streak counts weeks that met the plan) | done |
| read a chart | 1 (plus 1 per value) | Progress, Charts: every chart has its takeaway sentence in view; tap a column for its exact value | done |
| rate a past workout | 1 or 2 | Progress, History: Rate effort on a workout under 24 hours old, then a face | done |
| see why the block changed | 0 | the "What changed and why" card at the top of Today for the first 14 days of a block, dismissed with Got it | done |
| open the block plan | 1 | Plan tab | done |
| find an exercise's how-to | 2 | Show exercises on any workout, then How to (the guidance sheet: muscles, where to find it, set up, steps, mistakes, breathing, safety, alternatives, a video or a search); in a workout in progress it is 1 tap | done |
| change a preference | 2 | avatar, Preferences | done |
| sign out | 2 | avatar, Sign out | done |

### Exercise Feedback

Counted from a workout in progress (or, for the sheet tasks, from the open Feedback sheet); `e2e/exercise-options.spec.ts` asserts them. Decisions and states: [exercise-options.md](exercise-options.md).

| Task | Taps | Path |
|---|---|---|
| open Feedback from any row | 1 | Feedback on the open exercise, or the speech-bubble icon on any other row (Today, before Start, Plan) |
| swap the open exercise (the machine is taken) | 2 | Feedback on the open exercise, an alternative. Any other row: its icon, an alternative. Undo on the row or the toast: 1 |
| rate an exercise, from the sheet | 1 | Good, OK or Not for me; the reason chips and a note follow |
| never again, from the sheet | 2 | Never again, then Swap it now (or Leave it out from my next block) |
| restore an excluded exercise | 3 | avatar, Excluded exercises, Restore |

## First-run journey

Taps are counted from the first launch with an invited address. The tab bar is hidden throughout.

| Step | Screen | Taps | Notes |
|---|---|---|---|
| 1 | Sign-in: what the app is, invite-only note, Privacy link, disclaimer | 2 to 3 | Google: 1 tap. Email: type the address, "Email me a code", type the code (the sixth digit submits; resend after 30 s) |
| 2 | Step 1 of 4, About you | 3 | experience, goal, Next |
| 3 | Step 2 of 4, Schedule | 3 | days per week (one control, "My week is flexible" optional), workout length, Next |
| 4 | Step 3 of 4, Equipment | 2 | a preset, Next; categories and "Equipment to avoid" are optional |
| 5 | Step 4 of 4, Health and notes | 1 | Save and continue (everything is optional) |
| 6 | Waiting screen (until the first block is built) | 0 | checks by itself, 5 s growing to 60 s, paused while the app is hidden; "Check again", "Edit my answers", "Sign out", "Email support" |
| 7 | Today | 0 | the first block is the plan |

About 9 taps after the code for a person who uses a preset. Back returns one step, by the button or the system Back (each step after the first owns one history entry, `useStepEntries`; the answers stay); the waiting screen keeps polling when the connection drops and shows "Can't reach the server, trying again" instead of an error screen; a reload keeps the draft on the device until the save succeeds. A blocked address (not invited, removed, conflicting sign-in, unconfirmed email) lands on a screen with one next step and an "Email support" link when `VITE_SUPPORT_EMAIL` is set.

## Before the plan: terms and invites

- **Terms screen.** After sign-in, a person on the list who has not accepted the current `TERMS_VERSION` sees "One thing before you start": the disclaimer, one checkbox ("I have read the privacy notice and understand this is not medical advice."), a link to the notice and Continue. It comes before onboarding and again whenever the version changes; the server records the accepted version (`accept_terms`).
- **Invite code.** On "This email address isn't on the list", **Have an invite code?** opens one field and Join; a good code puts the person on the list and lands them on onboarding. Wrong, used and expired codes say the same sentence; five wrong tries in an hour lock the person out for the hour.
- The disclaimer line stands beside every coach note: the Plan tab note, the "What changed and why" card on Today and the day's brief.

# Glossary

One word per idea, on every screen. Use these terms in the app, in copy and in tests.

| Term | Means | Not |
|---|---|---|
| Block | About four weeks of workouts the coach makes for you. A new block starts when the last one ends. The stored title is `Workout 7`; the screen says "Block 7". | programme, cycle, plan (as a thing; "Plan" is only the name of the tab that shows the block) |
| Planned | The workouts a block asks for: the non-bonus days of the week times its weeks. Known for the current block; older blocks estimate it from how often you trained, and a screen reader hears "estimated". Written "9 of 12 workouts". | target, goal |
| Workout | One training day of a block: a list of exercises done in one visit. | session, routine, training day |
| Exercise | One movement in a workout, such as a squat or a row. | lift, move |
| Set | A group of repetitions done without a break. In a workout you can log each one: its weight in kg and its reps, then confirm it with its numbered circle. Sets are confirmed in order: only the next circle can be tapped (a later one says "confirm set 1 first"), and undoing a set also takes back the sets after it. | round |
| Swipe to complete | Swiping an exercise row confirms every set not yet confirmed with the numbers shown and completes it; Undo (or swiping back) takes those sets back. | tick |
| Sets × reps | "4 × 8" is 4 sets of 8 repetitions; "4 × 6–8" is 4 sets of 6 to 8. Explained once, in the workout in progress, and in the help list. Free text after the numbers ("back and forth") is shown as a note. | "4 / 8" |
| Effort | How hard a workout felt, from 1 (easy) to 5 (max). It shapes the next block. Defined in one line on the rating sheet. | RPE, difficulty |
| Personal record | A workout in which an exercise's estimated one-rep max beat every earlier workout (the first workout is the baseline). Shown with a star and "PR". | PB, best (alone) |
| Estimated one-rep max | The heaviest single rep you could probably lift, worked out from a set (weight × (1 + reps ÷ 30), sets of 1 to 12 reps). Written "about 82 kg for one rep". | 1RM, e1RM (in copy) |
| Hard set | A logged set with at least one rep; the coach counts them per muscle group per week against a range. | working set |
| Deload | The lighter fourth week of a block, shaded on the weight chart. | recovery week |
| Streak | Consecutive weeks (Monday to Sunday) that met the plan: the block's workouts per week this block; weeks before this block began count with 2 workouts (or the block's own number when it is lower). The week in progress never breaks it. | |
| Bodyweight exercise | An exercise with no added load (push-up, sit-up, ab wheel rollout, back extension). Its sets are logged in reps only; the pill reads "12 reps" and "Add weight" appears only inside the editor sheet, for a weighted variation. | "Add weight" on the pill |
| Timed hold | An exercise held for time (plank). Its sets are logged in seconds (5 s steps); the pill reads "45 s". | |
| Rest | The pause between sets; the timer starts when a set is confirmed or an exercise is completed. | break |
| Complete / done | An exercise is completed by swiping its row or by confirming all its sets. "Done" finishes and saves the workout. | tick (in copy) |
| Feedback | The control on every exercise row (the word on the open exercise of a workout, a speech-bubble icon on every other row, and beside Close in its How to) that opens Swap, How was it? and Never again for that exercise. | Options, menu, more, ⋯ |
| Swap | Replace an exercise with one of up to four alternatives the coach stored for the same slot ("Same movement" or "Same muscles"), for the rest of the block; the row says "Swapped from <name>" with Undo. Not an exclusion: the next block chooses afresh. | substitute, replace, exchange |
| Never again / excluded | An exercise you left out for good: every next block leaves it out (this block keeps it unless you swap it). A *Hurts* rating does the same. Settings, Excluded exercises lists them with Restore. | banned, blocked, hidden |
| How to | The labelled button on each exercise row that opens its guidance: muscles worked, where to find it, set up, steps, mistakes, breathing, safety, alternatives and a video. Not a question mark. | ? |
| Draft guidance | The badge shown while a person has not yet reviewed an exercise's guidance. | beta, AI |
| Privacy notice | The page at `#/privacy` and the line a person accepts before onboarding. | privacy policy, terms and conditions |
| Invite code | The one-use code a friend types on "Have an invite code?" to join. | token, key, voucher |
| Export my data / Delete my account | The two Settings rows that download or erase everything stored about the person. | download your information, deactivate |
| Search YouTube | The button when no checked video exists: it opens YouTube's results for the exercise name and equipment, and says it is a search. | Watch video (for an unchecked one) |

Rules

- No vendor or service name is shown to a person (the sign-in provider, the database host), with one exception: the privacy notice (`content/privacy.ts`) must name the services that handle their data. The notice is a lazy chunk the screen test does not render.
- Time is said in plain words: "today", "yesterday", "3 days ago", "2 weeks ago" (`relativeDay`). Never "14d ago".
- Support text is at least 12 px; buttons and rows are at least 44 px.

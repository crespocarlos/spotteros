# Coach quality: audit, eval and what is still unmeasured

Group 5.5 of the product program. It reads the whole coach pipeline the way an experienced strength coach would, measures it with hard validators on 23 profiles, fixes what the planner (free to measure) gets wrong, and rewrites the model prompt. The measurable part is measured. The model part is not: nobody has called the model, so every claim about the prompt below is a design claim until the owner runs the commands in "What is unmeasured".

Contents: [Results](#results) · [Audit](#audit) · [Ranked problems](#ranked-problems) · [The eval](#the-eval) · [Prompt work](#prompt-work) · [Review fixes](#review-fixes) · [What is unmeasured](#what-is-unmeasured) · [Proposals not done](#proposals-not-done)

Evidence is cited as `file:line` at commit `87abf3a` (the base of this branch) unless it says "now".

## Results

27 profiles, 17 validators, the deterministic planner (the `--fallback-only` path, which is also what a model run falls back to). Cells are profiles passing a validator, out of the profiles it applies to. Regenerate with `CEBOLA_NO_DOTENV=1 npm run coach:eval`; the table is `coach/evals/report.md`, and tests fail when it is stale or when the numbers in this file stop matching it.

Not every check is equally honest, so the validators are split (`independence` in `coach/evals/validators.ts`):

- **Independent** (11): judged against a standard written apart from the planner (the windows and lists in `coach/evals/standards.ts`, the app's own `parseSchedule`, the exercise bank). The planner can fail these.
- **Consistency checks of shared logic** (6, marked † below): they apply the planner's own bands, muscle credit, logging kind, novelty rule or disliked-pick rule. A pass shows the plan agrees with itself, not that it is right.

The headline counts only the independent checks.

| | 87abf3a (before) | first pass (before the review fixes) | now |
|---|---|---|---|
| **Independent checks (headline)** | 117/165 (70%) | 165/165 (100%) | **254/255 (99%)** |
| Consistency checks of shared logic | 34/82 (41%) | 68/82 (82%) | 95/116 (81%) |
| All checks | 151/247 (61%) | 233/247 (94%) | 349/371 (94%) |

Percentages are rounded down, so 100% means every check passed.

By validator (profiles passing, out of the profiles it applies to):

| Validator | 87abf3a | first pass | now |
|---|---|---|---|
| schedule_shape (app `parseSchedule`, nothing repaired) | 20/20 | 20/20 | 27/27 |
| equipment (owned, not avoided) | 20/20 | 20/20 | 27/27 |
| injury (no tag from a hand-written list per injury) | 5/5 | 5/5 | 6/6 |
| time_budget (day estimated again from reps, sets, rest and set-up, plus warm-up, within session length +10%) | 18/20 | 20/20 | 26/27 |
| rep_rest (reps and rest inside the goal's window) | 6/20 | 20/20 | 27/27 |
| order (compound before isolation, big lifts first) | 10/20 | 20/20 | 27/27 |
| no_duplicates (none twice a day, none over twice a week) | 20/20 | 20/20 | 27/27 |
| days (core days never over the minimum asked for, at most 6 training days) | 18/20 | 20/20 | 27/27 |
| deload (marked, in `week_plan` and said in words; data only, the app does not show it) | 0/20 | 20/20 | 27/27 |
| stable_mains (beginner and returning mains are stable lifts) | not measured | not measured | 6/6 |
| exclusions (no excluded exercise; every swap option fits the equipment, injuries and exclusions) | not measured | not measured | 27/27 |
| volume† (weekly hard sets inside the bands) | 0/20 | 13/20 | 15/27 |
| frequency† (chest, back, quads, hamstrings on two days) | 13/20 | 15/20 | 22/27 |
| push_pull† (pull at least 0.8 of push, at most 2x) | 13/20 | 18/20 | 23/27 |
| logging† (bodyweight, holds and loaded work logged right) | 6/20 | 20/20 | 27/27 |
| novelty† (rotating slots changed from the last block) | 2/2 | 2/2 | 6/6 |
| preferences† (no disliked exercise where a liked or neutral candidate of the slot fits; soft, like novelty) | not measured | not measured | 2/2 |

How to read the three columns. 87abf3a and the first pass were measured with the 14 validators and 20 profiles of that time; the validators then changed (time and days and deload are stricter and independent, stable_mains is new) and three profiles were added (returning after 4 weeks away, a brand-new person, a 30-minute strength lifter), so the columns are not the same exam. Later the `exclusions` validator and two profiles with excluded exercises (`exclusions-anchored-main-4d`, whose excluded main lift the block would otherwise anchor, and `exclusions-injury-knee-3d`) were added; neither changed a number of the other profiles. Then the `preferences` validator and two profiles with ratings (`ratings-disliked-anchor-4d`, whose disliked main lift the block would otherwise anchor, and `ratings-likes-dislikes-3d`) were added; a case's `ratings` apply to its own block only, and no other profile changed. The first pass is quoted from what that run reported. The drop in `volume` is a decision, not a bug: no exercise gets more than 4 sets from a move (3 for an isolation exercise after a main lift), strength and powerbuilding no longer fill chest and shoulder volume with flyes and lateral raises, and an injured region is never topped up. Bands the equipment or the session cannot reach now show as misses, which is the truth the first pass hid by stacking five sets on one isolation exercise.

The model path was not measured before (nothing recorded). The same 23 profiles with a **simulated** model answer replayed through `generateBlock` (`recorded/simulated/`; 20 accepted as answered, 3 sent to the fallback by `weekly_repeat`) are in a separate table in the report, marked "SIMULATED answers, plumbing only" and left out of the headline. Those answers come from `modelAnswer()` in `coach/fixtures.ts`, not from a model: they test the plumbing and the validators, nothing about model judgement.

**Do not read the headline as "good".** The windows in `coach/evals/standards.ts` were written by the same author as the planner tables; they are the widest range I would still call right for each goal, and a coach should read that file and move any that look wrong (a fast test, `coach/evals/standards.test.ts`, checks every `GOAL_REPS` and `GOAL_REST` cell and the short-session rest caps sit inside them). The injury list and the time formula are written separately from the planner on purpose; the volume, frequency, push-pull, logging and novelty checks are not, which is why they are not in the headline.

### What still fails, and why

All of it is the planner meeting a limit that code cannot remove, or a standard it does not yet meet.

- **time_budget, 1 profile (independent).** `intermediate-fatloss-3to4d-gym-flex`: Full Body A and C come to about 50 minutes with the warm-up against a 49.5 limit. The planner counts 40 seconds of work a set whatever the reps; a 12 to 15 rep set takes about 50. Fix: price the work from the reps in `plan/time.ts`; not done (it changes every trim). A test pins this single failure.
- **Bodyweight equipment (2 profiles: `beginner-fatloss-3d-bodyweight-30min`, `intermediate-hypertrophy-4d-bodyweight-bar`).** With only a mat the bank has no pulling exercise, no rear-delt and no biceps exercise, and no hamstring exercise beyond the glute bridge; with a pull-up and dip station it has chin-ups and pull-ups and nothing for rear delts. The planner reports `unreachable` and drops those slots; the block now says so in its adaptations (`equipment_gap`, with a suggestion such as a pull-up bar or a towel row). Fix is data: add floor and doorway pulling work to `data/exercises.json`.
- **Sessions that cannot hold the bands (30 minutes, or no room in a day).** `intermediate-general-3d-gym-30min` and `intermediate-strength-3d-gym-30min` have about 75 working minutes a week for ten muscle groups. The 30-minute strength profile is the visible case: with the short-session rest caps the days still run about 3 minutes over the budget, the block says so (`shorter_sessions_limit`), and volume, frequency and push-pull miss. This is a product decision: either the bands scale with weekly time or the person is told; today the person is told.
- **Isolation caps and the injury guard (volume only).** `advanced-strength-4d-gym-90min` (chest 11 against 12, no fly top-up for strength), `heavy-avoid-lists-4d` (chest 9 against 10), `injury-lower-back-hip-3d`, `injury-other-2to3d`, `injury-shoulder-neck-3d` (triceps 7 against 8) and `intermediate-strength-3d-gym-intensity` (biceps 4.5 against 8) miss one band by a set or three because a day is full or the cap stops the top-up.
- **Two days at home with dumbbells and a bench.** `beginner-general-2d-home-dumbbells` and `intermediate-maintenance-2d-home` get hamstrings on one day only (the hinge pool at home is small and no leg curl is available), and the maintenance profile is short of rear delts and biceps.

The full list with every number is `coach/evals/report.md`.

## Audit

### Block structure and periodisation

- Four weeks, three build and a deload (`config.ts:94-97`, `plan/phase.ts:22`), three phases cycling volume, intensity, variation (`config.ts:5`, `phase.ts:3-8`). Reasonable for a monthly cadence and an app that regenerates monthly.
- **The deload was a label, not a prescription.** `Schedule.deload_weeks` existed; the 0.6 sets and 0.9 load multipliers (`phase.ts:25-27`) went nowhere: `grep setsMultiplier` finds no reader outside the planner and its tests. Now fixed in the data (`week_plan`, `run/schedule.ts`); the app does not read it yet.
- **There is no progression across weeks.** The schedule carries the week-1 prescription only (`run/schedule.ts:70`). `plan/progression.ts` (double progression) was used by no production code, only its own test, and has been deleted with its test (nothing planned uses it; Group 6 is exercise guidance). The app does start each set from the last logged set (`frontend/src/utils/setEntries.ts`), so progression works on the device by habit, not by rule; the coach neither suggests a load nor tells the model one.
- The coach never read set data (`history/facts.ts` used only `sessions`). `Facts.stalledExerciseIds` was initialised to `[]` and never filled (`facts.ts:72`), so `adapt.forceRotate` and the "stalled exercises are rotated out" rule were dead. Now filled from `session_sets`, with a stall rule that needs four build-week sessions in the last eight weeks and two non-improving ones in a row (see Review fixes).

### Split by days per week

- 5 and 6 days clamped to 4 core days plus an optional bonus day (`plan/split.ts:123-134`): a person who asked for six sessions got five at most, and the fifth was a 5-slot add-on. Now 5 and 6 have their own splits (upper/lower/push/pull/legs and push/pull/legs twice).
- The 2-day plan trained chest on one day only, so it failed the twice-a-week frequency rule. Now day B presses horizontally too.
- Bonus day: chosen from the groups lowest against the band midpoint (`split.ts` `buildBonusDay`), a good idea, but it ordered its slots by band deficit, so calves came before a curl and a cable fly followed a calf raise.

### Exercise selection and order

- Order inside a day is fixed by templates. Most were right; `FULL_BODY_C` put a secondary squat after an accessory row (`split.ts:45`), and the bonus day opened with isolation work. 10 of 20 profiles failed the order check; now all pass.
- Selection ranks only by novelty and recency (`select/candidates.ts` `rankKey`; the person's ratings now come between them, see [coach.md](coach.md)) and breaks ties with a seeded random draw (`select/fallback.ts`). The bank's `fatigue` and `unilateral` fields are read by nothing (`grep fatigue coach` finds only the type). So the fallback never prefers a stable machine for a beginner, a low-fatigue option for a long session, or a unilateral movement to correct imbalances.
- `experience` changes only the volume bands (x0.6, x1, x1.2); sets per exercise, rep ranges and exercise choice are the same for a beginner and an advanced lifter (`grep experience coach/plan coach/select` finds nothing).
- Antagonist balance was not checked anywhere. Pull to push was below 0.8 in 7 of the 20 profiles at baseline (0.00 for the bodyweight profile, 0.14 for the 30-minute one); the planner now steers toward pull at least 0.8 of push.

### Volume against the bands

- **The planner sized sets from the average muscles of each pattern, then the exercises were chosen, and the real volume was only a soft warning** (`select/validate-plan.ts:147`, rule `volume`, severity soft). The fallback repaired only novelty and weekly repeats (`fallback.ts`), so the real volume was out of band for 20 of 20 profiles. For the model path this was worse; see "Prompt and model path".
- Now `select/rebalance.ts` moves sets (and, with no model, exercises) after the choice until the real volume is in band, within time and set limits.

### Rep ranges, rest, goal and experience

- **Goal was not an input.** `repRange(role, phase)` and `restSeconds(role, phase)` (`phase.ts:11,16`) took no goal, so strength, hypertrophy, fat loss, maintenance and general fitness all got main 6 to 8 reps and 150 s rest. Fat loss and strength lifters were prescribed the same block. Now per goal tables (`GOAL_REPS`, `GOAL_REST` in `config.ts`).
- Holds: a plank was prescribed `2 / 10 to 15` and logged in seconds, so the app showed a 10 to 15 second target (`logging` 6 of 20 right). Now a hold is `2 / 20 to 40 seconds`.

### Session time

- `estimateMinutes` is a sound model (work seconds plus rest plus setup per slot, `plan/time.ts`). Trimming removes isolation and accessory work only; main, secondary and core are never touched (`time.ts:21`). The test `a 30-minute session cannot fit its protected slots` documents that on purpose. Measured now: an intermediate strength profile with 30-minute sessions gets days of 42 minutes with the warm-up (40% over); hypertrophy gets 34. The eval's 30-minute profiles pass because fat-loss and general-fitness rests are short. A strength or powerbuilding 30-minute profile would fail `time_budget`; see "Proposals not done".

### Injuries and equipment

- Equipment and injury filters are applied twice (pool filter, then a validator recomputed from the bank, `validate-plan.ts`), and both held for 20 of 20 profiles. `INJURY_BLOCKS` covers every bank `contra` tag (`config.ts:8-17`, `UNBLOCKED_BY_DESIGN` is empty).
- Known weakness, documented in `docs/coach.md`: the table is only as good as the bank tags; a hip injury blocks only deep knee flexion, and `other` blocks nothing.

### Bodyweight and timed exercises

- `logging` is derived from the bank's equipment and a list of three timed ids (`lib/logging/kind.ts`). Correct for the bank today, but `side-plank-hip-dip` and `stability-ball-plank-rocking` are repeated, not held, and the validator knows the difference. The rep range was the bug, not the kind.

### Variety against repeat

- Measured on six consecutive blocks of one intermediate profile: 17%, 7%, 3%, 14% and 10% of exercises repeated from the previous block, and 128 different exercises across the six blocks. Variety is not a problem.
- The opposite is a risk: `NOVELTY_MIN = 0.6` applies to everyone (`config.ts:24`). For a beginner, changing six of ten rotating slots every month interrupts the practice of the lifts that make beginners progress. Not changed (the product says variety is a goal); proposed below.

### Adaptation and the ledger

- `adapt` reads adherence, effort, session length and skip rates and turns them into five adjustments (`plan/adapt.ts`), and tells the person why in plain words (`adaptReasons`). Good design: code decides, the model does not.
- It is blind to a break. Two missing weeks and two missing months both look like "adherence below 0.7": the bonus day is dropped, nothing else. A person returning after a long break gets a full-volume block. The frontend knows about long breaks (`isLongBreak`, 14 days) but the coach does not.
- Stalls could not happen (above); with set data they now do.

### Prompt and model path

- **The model was asked to fix something it could not.** `generateBlock` accepted an answer only with zero violations (`model/generate.ts:215`), including soft ones. The only soft violation almost every real answer had was `volume`, which depends on sets the model cannot change. So a normal run made up to three calls (the existing test `only soft violations after three attempts` shows exactly this), tripling cost and latency, then shipped the third answer with warnings. Now volume is rebalanced in code inside the loop.
- **No effort or thinking setting** (`model/llm.ts:49-57`): Claude Sonnet 5.5 runs adaptive thinking at its default effort (`high`), and thinking tokens count against `max_tokens`, which was 4096 for an answer of 1.5 to 2k tokens. A task that is a constrained choice among ranked candidates plus short text does not need that, and the cap invited truncation (`max_tokens` is one of the retry reasons).
- **The user message was 2.9 times its useful size.** It sent all 50 equipment keys and a `summary` string repeating the other fields (`prompt.ts:64-81`), every candidate as an object with id, name, `novel` and `anchor` (`prompt.ts:55`), and the full candidate list for slots with one candidate that the model does not choose. 17.7k characters for a 4-day profile; every retry sends it again.
- The system prompt was clear and had no shouting, but: the hard rules (candidates only, one per day, 60% novelty) were not stated at all, they were enforced; "aim to change most of the slots" asked for something the validator checks; no self-check; no progression guidance; and a long counter-example in the briefs paragraph.
- **Schema.** `buildToolSchema` constrains choices with a per-slot `enum` and `additionalProperties: false`; `checkToolInput` repeats every rule by hand because enums and lengths are not enforced by the API for a non-strict tool (`schema.ts:90`). That is the right belt and braces. `strict: true` is not set; the schema uses `maxLength`, `minItems` and `maxItems`, which strict tool use does not support, so turning it on without a measured run risks a 400 on every request (and a 400 is a fatal status that goes straight to the fallback). Not changed.
- **Failure path.** Retries quote the violations and the rejected choices (`retryMessage`), a 4xx goes straight to the fallback with the reason, 429 and 529 back off without counting, and the run is capped by `MAX_RUN_INPUT_TOKENS`. Sound. One more gap: the retry resends the whole user message, so a retry costs the same as the first call.
- **Caching: not added, on purpose.** Render order is tools, then system, then messages. The tool schema carries the per-slot enums, so it differs for every person, and the system prompt after it can never hit across people. Within one run, the retry shares tools, system and first user message, so a breakpoint on the user message would hit on a retry, at 0.1x input. But a write costs 1.25x on every first call, and after the rebalance fix a retry is rare; the break-even is a retry rate above about one in four. Add `cache_control` on the first user message only if the owner measures a retry rate above that. The stable system prompt is about 1.1 to 1.5k tokens, near the minimum cacheable size, and has no one to share with.

### Fallback against the model

Where the deterministic fallback is better: it never breaks a hard rule, repeats nothing across blocks beyond what the history ranks, costs nothing, and gives the same plan for the same input. Where it is worse: it writes no briefs or note (the person gets a plain plan), it cannot read free text (`athlete_notes`, `session_notes`), it does not weigh favourites, and it picks among ties by a seeded draw rather than by fit. The model's real contribution is exactly those three things, which is why the prompt now spends its words there.

## Ranked problems

By what a person would notice first. "Fixed" means a unit test and a validator that moved.

| # | Problem | Evidence | Status |
|---|---|---|---|
| 1 | Goal ignored: strength, hypertrophy, fat loss, maintenance all got the same reps and rest | `phase.ts:11,16` | Fixed: `GOAL_REPS`/`GOAL_REST`, `rep_rest` 6/20 to 20/20 |
| 2 | Real weekly volume out of band for every profile | `validate-plan.ts:147`, fallback repairs only novelty | Fixed in part: `rebalance`, `volume` 0/20 to 11/23 (rest is equipment, time, the set caps and the injury guard) |
| 3 | Model asked three times for a volume fix it cannot make: triple cost and latency | `generate.ts:215`, test `only soft violations after three attempts` | Fixed: rebalance inside the loop, and a soft `volume` miss never triggers a retry (a test: one attempt); unmeasured on the real model |
| 4 | Days of a block ran in an order a coach would not write (secondary after accessory, calf raise opening the bonus day) | `split.ts:45` | Fixed: `order` 10/20 to 23/23 |
| 5 | Planks and hollow holds prescribed as 10 to 15 reps | `schedule.ts`, `logging` 6/20 | Fixed: seconds, `logging` 23/23 |
| 6 | Five and six training days not honoured | `split.ts:123` | Fixed: own splits, `days` 18/20 to 23/23; the fifth day of the 5-day split is plain "Legs"; core days never exceed the minimum asked for and a week never has more than 6 training days |
| 7 | Deload only a label; no progression across weeks; `progression.ts` unused | `phase.ts:25`, `schedule.ts:70` | Data fixed (`week_plan` and one adaptations line), `deload` 0/20 to 23/23; the app does not show it; `progression.ts` deleted |
| 8 | Stall rotation dead: `stalledExerciseIds` never filled | `facts.ts:72` | Fixed from set data, then tightened in review (build weeks, last 8 weeks, never an anchored main lift, at most 3 a block) |
| 9 | 30-minute strength or powerbuilding days run 40% over; main and secondary never trimmed | `time.ts:21`, measured above | Reduced: rests capped at 45 minutes or less (a 45-minute strength day now fits; a 30-minute one runs about 3 minutes over its budget and the block says so) |
| 10 | Bodyweight-only people get no pulling, rear delt, biceps or hamstring work | `report.md`, bank contents | Disclosed in the block (`equipment_gap`); the data fix is still a proposal |
| 11 | Returning from a long break gets a full block; beginners rotate 60% of exercises monthly; `experience`, `fatigue`, `unilateral` unused | `adapt.ts`, `config.ts:24` | Fixed in part: a return (adherence under 0.7 and 14 or more days away) starts at 0.7 of the sets; beginner and returning mains are stable lifts (uses `fatigue` and `unilateral`); beginners still rotate 60% (proposal) |
| 12 | Prompt: user message 2.9x useful size, effort left at default, 4096 token cap, rules unstated | `prompt.ts:55-81`, `llm.ts`, `config.ts:40` | Rewritten: unmeasured |

## The eval

`coach/evals/` (documented in `docs/coach.md`):

- `profiles/*.json`: 23 named profiles. Beginner, intermediate and advanced; all six goals; 2, 3, 4, 5 and 6 days and two flexible ranges; bodyweight only, home dumbbells and a full gym; each injury tag (shoulder and neck, lower back and hip, knee, elbow and wrist, other); 30 and 90 minute sessions, with a 30-minute strength lifter whose days cannot fit; two returning profiles (a long break with almost no sessions, and four weeks away with the last workout 28 days ago, so week 1 starts lighter); a brand-new person with no history; a profile avoiding seven pieces of equipment; one with three earlier blocks and a bad last block (low adherence, very hard sessions, long workouts, skipped and stalled lifts) so adaptations show; all three phases.
- `validators.ts` and `standards.ts`: 15 pure functions, each with a passing and a failing unit test on a hand-made bank (`validators.test.ts`), each marked independent or a consistency check of shared logic. The injury list, the isolation patterns, the time formula, the week limit and the beginner main lifts are written in `standards.ts` and not read from the planner; `standards.test.ts` checks every planner rep and rest cell sits inside its window.
- `run.ts` and `report.ts`: generate, score, write `report.md`; the headline counts the independent checks. `generate.ts` builds earlier blocks first so a ledger is real. `replay.ts` runs a recorded answer through the real `generateBlock` with a fake client (no network); the answers are in `recorded/simulated/` and their table is labelled simulated.
- `judge.ts` and `rubric.md`: the opt-in live judge (below). Six criteria scored 1 to 5 with a justification, strict JSON. The old prompt it compares against is in `coach/fixtures/legacy/prompt-2.0.2/`.

The tests guard the report: a test fails if `report.md` is stale (it renders a fresh report and compares), if the numbers in this file stop matching it (the profile count and the three pass counts are checked), if an independent validator fails anywhere except the one named failure, and if volume, frequency or push-pull fall below their floors (45%, 75%, 80%).

## Prompt work

`coach/model/prompts/system.md` and `coach/model/prompt.ts` (`PROMPT_VERSION` is now `coach-3.1.0`).

What changed and why:

- **Hard rules stated once** (candidates only, none twice a day or over twice a week, at least 60% of rotating slots changed) in a section that says code enforces them and an answer that breaks one is sent back. Judgement rules follow in an explicit order: the athlete's notes, progress, variety, favourites.
- **Progression guidance that uses last time.** `coach/history/sets.ts` (`loadSetHistory`, `lastTimeFor`) reads `session_sets` and gives the prompt a one-line `last_time` summary per candidate exercise ("3 sets, top 60 kg x 8 (RPE 8)"). The prompt says to keep an exercise the athlete is progressing on when the 60% rule allows, to move away from one that stalled, and to use the line in a brief (add a rep until the top of the range, then the smallest load step). The deterministic fallback cannot use the numbers; it uses the same stalled list through `adapt`.
- **A self-check list** at the end, and no repeated rules.
- **Smaller user message.** The equipment list and `summary` are gone (candidates already respect equipment); candidates are an id to name object (best first, so the model can judge "same grip or equipment"), with the `novel` ids listed apart; a slot with one candidate is `fixed` with its name only.
- **Model settings** (`config.ts`): `MODEL_EFFORT = 'medium'` (override with `COACH_EFFORT` = low, medium, high or off), `MAX_OUTPUT_TOKENS = 8192`, `REQUEST_TIMEOUT_MS = 120000` (the call is not streamed, so it must outlast a full answer). The model is unchanged (`claude-sonnet-5-5`): no measurement shows another model is better, and nothing here argues for changing it.
- **Hold and week data**: not prompt work, but the prompt no longer has to say "reps" for a plank.

Size (characters; tokens are about characters over 3 for the conservative estimate in `config.ts` `CHARS_PER_TOKEN`, over 4 for ordinary English). The tool schema did not change.

| Request part | Before (`87abf3a`) | After | Change |
|---|---|---|---|
| System prompt | 3,697 | 4,534 | +23% |
| User message, 4-day gym profile | 17,681 | 14,146 | -20% |
| User message, 2-day home dumbbells | 6,091 | 5,072 | -17% |
| Tool schema, 4-day gym | 5,629 | 5,629 | 0 |
| **Whole request, 4-day gym** | 27,007 (9.0k tokens at /3, 6.8k at /4) | 24,309 (8.1k at /3, 6.1k at /4) | -10% |

The names cost about 3.5k characters of the user message (the first draft without them was 10,610, 40 percent smaller than before); they are kept because names let the model judge whether two choices in a day are the same grip or equipment. A test (`judge.test.ts`) holds the new user message, names included, to at most 85 percent of the old one. The assembled request for two profiles (system prompt, tool schema, user message with notes and last-time lines) is a snapshot in `coach/fixtures/prompt/` (`coach/model/prompt.snapshot.test.ts`); any change to the prompt, the schema or the planner shows up as a diff. `UPDATE_SNAPSHOTS=1 npm run test:coach` accepts a deliberate change.

Not done on purpose, with the reason: `strict: true` on the tool (schema uses `maxLength` and `minItems`, risk of a 400 with no way to measure), removing the candidate ids from the user message in favour of the tool enums (saves another 4k characters but changes how the model reads the task: needs the A/B below), prompt caching (above), a different model.

## Review fixes

A review of the first pass found nine problems; what was done about each, and what was decided differently.

1. **Stall detection** (`history/sets.ts`, `facts.ts`, `candidates.ts`). A stall now needs at least four sessions of the exercise from build weeks of the last 8 weeks, the best set of each of the last two no better than every one before it. Deload weeks come from the stored schedule (`deload_weeks`) for the block that is ending and from the `blocks` row (`from_date`, week 4) for older ones; a session that cannot be placed in a block is ignored. An anchored main lift is never rotated for a stall (the facts line says to add load), at most 3 stalled exercises are rotated per block, and the person is told only about the ones actually rotated. Keys the bank does not know are used nowhere.
2. **Model retry** (`model/generate.ts`). An answer is sent back only for a schema error, a hard violation, `novelty` or `weekly_repeat`; a soft `volume` miss stays a warning on the accepted plan (a test: an unreachable band is one attempt).
3. **Model settings.** Request timeout 120 s, `COACH_EFFORT` override, one log line per run (attempts, last stop reason, tokens), a fallback logged at warn level, candidates sent as id to name.
4. **Judge.** The estimate counts a generation at all its attempts; the run asks for one attempt when the budget left is below a worst-case call; a failing profile is recorded with no score; the comparison and the real cost always print. Every gate is unchanged.
5. **Beginners, returners, split.** Stable main lifts for beginners and returners; a return (adherence under 0.7 and the last workout 14 or more days ago) starts at about 0.7 of the sets with bands scaled to match and says so; core days never exceed the minimum asked for and a week has at most 6 training days unless 7 were asked for; "Legs B" without a "Legs A" is now "Legs".
6. **Rebalance.** The set caps, the spread, no flye or lateral-raise top-up for strength and powerbuilding, the budget rule for moves, the swap guard (an anchored slot is never swapped) and the injury guard; each has a test. The fallout is the lower `volume` rate above.
7. **Disclosure** (`plan/adapt.ts` `blockReasons`). The block stores `equipment_gap`, `shorter_sessions_limit`, `returning_lighter` and a `deload_week` line in `adaptations`; strength and powerbuilding rests are capped at 45 minutes or less (the old test that pinned a 45-minute overrun was rewritten). Decided differently: the copy says "workout" and "workout length setting" (the glossary's words, and the existing test forbids "session" there) instead of "session length", and a returning person is told "the sets listed are about 7 in 10 of a full week, so add a set where it feels easy from week 2" because the app shows one prescription for the whole block, so the whole block is lighter, not only week 1. Because every block has a deload week, every block now has at least one line, so the "What changed and why" card shows at the start of every block (for two weeks); the app needed no change.
8. **Validators** as described in Results: independent or shared, the headline on the independent ones only, the simulated model table kept apart, `HOLD_WINDOW`, `Record<Goal, GoalStandard>`, a window test.
9. **Loose ends.** `plan/progression.ts` deleted (unused); the old prompt moved to `coach/fixtures/legacy/prompt-2.0.2/`; a test compares `report.md` with a fresh render and another checks the numbers in this file; an eval profile for a brand-new person; `docs/coach.md` updated.

Deferred, not done: a single `buildSchedule` factory and an injectable today and time zone (Groups 6 and 8).

## What is unmeasured

The model-path improvement is **unmeasured**. Everything above about the prompt is a design argument, not a result. In particular unmeasured: whether the model follows the progression guidance, whether `medium` effort and 8192 tokens change quality or cost, whether the smaller user message loses anything, whether the first-attempt acceptance rate improved (expected: yes, because volume no longer causes retries), and how many tokens a run really uses.

Ratings on the model path are also **unmeasured**. The `preferences` validator and the two rated profiles score the deterministic planner only; the model-path table replays simulated answers, and none exists for a rated profile (so its `preferences` column reads `n/a`). Whether the model prefers `liked` and avoids `disliked` candidates, and how often the code's disliked repair (`repairDisliked` after an accepted plan, a `disliked_repaired` warning per slot) has to move one of its picks, needs a live run with rated profiles. A validator that applies to no profile of a table prints `n/a` in its pass-rate row, not 0%.

No key was available and spending is not approved, so nothing here called the API. Commands for the owner, from a shell where you have set `COACH_API_KEY` yourself (the eval never reads `.env`):

```bash
git checkout feat/pp-55-coach-quality   # or the commit that merges it

# 1. Free: see the estimate, spend nothing (no --yes-spend)
npm run coach:eval -- --judge

# 2. Judge the deterministic plans (measures the planner as the model sees it: 23 judge calls)
npm run coach:eval -- --judge --yes-spend --max-usd 2

# 3. The before/after of the prompt. Asks the model for a block per profile with each
#    prompt, then judges both. `before` = the system prompt and user message of 87abf3a
#    (kept in coach/fixtures/legacy/prompt-2.0.2/), `current` = this branch.
npm run coach:eval -- --judge --yes-spend --max-usd 15 --prompt-a before --prompt-b current

# 4. Same, for one system prompt file against another, with the current user message
npm run coach:eval -- --judge --yes-spend --max-usd 15 --prompt-a path/to/old.md --prompt-b coach/model/prompts/system.md
```

`--case <name>` runs one profile. Each live run prints its estimate first, refuses to start if the worst case is above `--max-usd` (a generation is counted at its 3 attempts, every attempt re-sending its input and writing its output cap), asks for a single attempt once the budget left is below one worst-case call, stops mid-run if the real spend passes the cap, records a profile that fails with no score instead of losing the rest, and always prints the comparison and the real cost. It never runs in CI or inside a test, and not without `--yes-spend`. With two prompts it prints one table: the mean of each rubric criterion, the hard-validator pass rate on the model's plans, model attempts per plan, how many plans fell back to the planner, and cost, with a delta column. Run 3 twice with a few days between runs before trusting a delta of less than half a point; the judge is a model too. Judge scores recorded before the judge went through the provider seam (forced JSON schema, low effort, the SDK's own retry) are not strictly comparable to later ones: the judge now runs at the provider's default effort, with `tool_choice` auto and one retry of its own.

Estimated cost, printed by the commands themselves with no key and no spend (Sonnet 5.5 at $2 in and $10 out per million tokens, the price table of the claude-api skill dated 2026-11-03, 3 characters per token so the input is overestimated; verify the current price list): run 2 is 23 calls, typical $0.24, worst case $0.42; run 3 is 92 calls (23 profiles x 2 prompts x one generation and one judge call), typical $1.93, worst case $14.02, which is why it needs `--max-usd 15` and is refused at the default cap of 2 (the worst case counts all three attempts of every generation writing its full output cap; the typical figure is what to expect, and the run stops at the cap anyway). For a cheaper first look use `--case`. Thinking tokens are billed as output, so a high effort can run past the typical figure.

What the report cannot tell you: whether the briefs read well in the app, and whether people train better on these blocks. Those need people.

## Proposals not done

In order of what I would do next.

1. **Show and apply the week plan in the app**: read `week_plan`, show week 4 as lighter (sets x0.6, load x0.9), and give each exercise a next-target line from the last logged set (the double-progression rule that used to sit in `plan/progression.ts` is in git history). The coach has the data and says the week-4 rule in one line of the block's "What changed and why" card; the app does not show the plan. Frontend work.
2. **Scale the bands with weekly time, or tell the person.** A 30-minute, three-day person cannot reach the bands; the block now says some workouts run long (`shorter_sessions_limit`), but lowering the bands for short weeks is a product decision.
3. **Trim protected slots for short sessions**: when a day is still over after trimming, cut core to one slot, secondary and main to the minimum sets, rather than leave it over (`time.ts:21`). Rests are now capped for strength and powerbuilding at 45 minutes or less; the 30-minute case still overruns by about 3 minutes (`skeleton.test.ts` pins that).
4. **Bodyweight exercises in the bank**: a floor row variant (towel or table row), prone Y raise, Superman, reverse snow angel, Nordic hamstring curl negative, single-leg glute bridge. Then `npm run gen:exercise-ids`. Moves several validators for two profiles.
5. **Beginners rotate fewer slots** (`NOVELTY_MIN` 0.3) and keep main lifts for two phases. The long-break rule and stable beginner mains are done.
6. **Use `fatigue` and `unilateral` in ranking** beyond the beginner mains: low fatigue first for sessions of 45 minutes or less, unilateral to fill an imbalance.
7. **Price the work of a set from its reps** in `plan/time.ts` (40 seconds whatever the reps today): the independent time check fails one profile because of it.

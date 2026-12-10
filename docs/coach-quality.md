# Coach quality: audit, eval and what is unmeasured

Audit of the coach pipeline, measured with hard validators on 27 profiles. The planner was fixed and the model prompt rewritten. Nobody has called the model, so every claim about the prompt is a design claim until you run the commands in "What is unmeasured".

Contents: [Results](#results) · [Audit](#audit) · [Ranked problems](#ranked-problems) · [The eval](#the-eval) · [Prompt work](#prompt-work) · [Review fixes](#review-fixes) · [What is unmeasured](#what-is-unmeasured) · [Proposals not done](#proposals-not-done)

Evidence is cited as `file:line` at commit `87abf3a` (the base of this branch) unless it says "now".

## Results

27 profiles, 17 validators, the deterministic planner (the `--fallback-only` path, also what a model run falls back to). Cells are profiles passing a validator, out of the profiles it applies to. Regenerate with `CEBOLA_NO_DOTENV=1 npm run coach:eval`. The table is `coach/evals/report.md`; tests fail when it is stale or when the numbers in this file stop matching it.

Validators are split by `independence` in `coach/evals/validators.ts`:

- **Independent** (11): judged against a standard written apart from the planner (`coach/evals/standards.ts`, the app's `parseSchedule`, the exercise bank). The planner can fail these.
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

The columns are not the same exam:

- 87abf3a and the first pass used 14 validators and 20 profiles. Since then time, days and deload became stricter and independent, `stable_mains` was added, and three profiles were added (returning after 4 weeks away, a brand-new person, a 30-minute strength lifter).
- Later: `exclusions` with `exclusions-anchored-main-4d` and `exclusions-injury-knee-3d`; then `preferences` with `ratings-disliked-anchor-4d` and `ratings-likes-dislikes-3d` (a case's `ratings` apply to its own block only). Neither changed a number of the other profiles.
- The drop in `volume` is a decision: no exercise gets more than 4 sets from a move (3 for an isolation exercise after a main lift), strength and powerbuilding no longer fill chest and shoulder volume with flyes and lateral raises, and an injured region is never topped up. Bands the equipment or session cannot reach now show as misses. The first pass hid them by stacking five sets on one isolation exercise.

The model path had no earlier measurement. The same 27 profiles with a **simulated** model answer replayed through `generateBlock` (`recorded/simulated/`; 24 accepted as answered, 3 sent to the fallback by `weekly_repeat`) sit in a separate report table marked "SIMULATED answers, plumbing only", outside the headline. The answers come from `modelAnswer()` in `coach/fixtures.ts`; they test plumbing and validators, not model judgement.

**Do not read the headline as "good".** The windows in `coach/evals/standards.ts` were written by the author of the planner tables: the widest range still called right for each goal. A coach should read that file and move any that look wrong. `coach/evals/standards.test.ts` checks every `GOAL_REPS` and `GOAL_REST` cell and the short-session rest caps sit inside them. The injury list and the time formula are written apart from the planner on purpose. The volume, frequency, push-pull, logging and novelty checks are not, so they stay out of the headline.

### What still fails

The full list with every number is `coach/evals/report.md`.

| Failure | Profiles | Cause and fix |
|---|---|---|
| time_budget (independent) | `intermediate-fatloss-3to4d-gym-flex` | Full Body A and C come to about 50 minutes with the warm-up against a 49.5 limit. The planner counts 40 seconds of work a set whatever the reps; a 12 to 15 rep set takes about 50. Fix: price the work from the reps in `plan/time.ts`. Not done (it changes every trim). A test pins this single failure. |
| Bodyweight equipment | `beginner-fatloss-3d-bodyweight-30min`, `intermediate-hypertrophy-4d-bodyweight-bar` | With only a mat the bank has no pulling, rear-delt or biceps exercise and no hamstring exercise beyond the glute bridge. With a pull-up and dip station it has chin-ups and pull-ups, nothing for rear delts. The planner reports `unreachable`, drops those slots and says so in the adaptations (`equipment_gap`). Fix is data: add floor and doorway pulling work to `data/exercises.json`. |
| Sessions that cannot hold the bands | `intermediate-general-3d-gym-30min`, `intermediate-strength-3d-gym-30min` | About 75 working minutes a week for ten muscle groups. The 30-minute strength days still run about 3 minutes over with the short-session rest caps; the block says so (`shorter_sessions_limit`). Volume, frequency and push-pull miss. Product decision: scale the bands with weekly time, or tell the person (today). |
| Isolation caps and the injury guard (volume only) | `advanced-strength-4d-gym-90min` (chest 11 against 12, no fly top-up for strength), `heavy-avoid-lists-4d` (chest 9 against 10), `injury-lower-back-hip-3d`, `injury-other-2to3d`, `injury-shoulder-neck-3d` (triceps 7 against 8), `intermediate-strength-3d-gym-intensity` (biceps 4.5 against 8) | One band missed by one to three sets: a day is full or the cap stops the top-up. |
| Two days at home with dumbbells and a bench | `beginner-general-2d-home-dumbbells`, `intermediate-maintenance-2d-home` | Hamstrings on one day only (small hinge pool, no leg curl). The maintenance profile is also short of rear delts and biceps. |

## Audit

What was found, with the fix where one exists.

### Structure, split and order

- Four weeks, three build and a deload (`config.ts:94-97`, `plan/phase.ts:22`), three phases cycling volume, intensity, variation (`config.ts:5`, `phase.ts:3-8`). Reasonable for a monthly cadence.
- **The deload was a label.** The 0.6 sets and 0.9 load multipliers (`phase.ts:25-27`) went nowhere: `grep setsMultiplier` finds no reader outside the planner and its tests. Now in the data (`week_plan`, `run/schedule.ts`); the app does not read it.
- **No progression across weeks.** The schedule carries the week-1 prescription only (`run/schedule.ts:70`). `plan/progression.ts` was used only by its own test and is deleted. The app starts each set from the last logged set (`frontend/src/utils/setEntries.ts`), so progression happens on the device by habit. The coach neither suggests a load nor tells the model one.
- 5 and 6 days were clamped to 4 core days plus a bonus day (`plan/split.ts:123-134`). Now they have their own splits (upper/lower/push/pull/legs and push/pull/legs twice).
- The 2-day plan trained chest on one day and failed the frequency rule. Now day B presses horizontally too.
- The bonus day (`split.ts` `buildBonusDay`) ordered slots by band deficit: calves before a curl, a cable fly after a calf raise. `FULL_BODY_C` put a secondary squat after an accessory row (`split.ts:45`). 10 of 20 profiles failed the order check; now all pass.

### Selection and volume

- Selection ranks only by novelty and recency (`select/candidates.ts` `rankKey`; ratings now sit between them, see [coach.md](coach.md)) and breaks ties with a seeded draw (`select/fallback.ts`). `fatigue` and `unilateral` in the bank are read by nothing (`grep fatigue coach` finds only the type).
- `experience` changes only the volume bands (x0.6, x1, x1.2). Sets per exercise, rep ranges and exercise choice are the same for a beginner and an advanced lifter.
- Antagonist balance was checked nowhere. Pull to push was below 0.8 in 7 of 20 profiles at baseline (0.00 bodyweight, 0.14 the 30-minute profile). The planner now steers toward pull at least 0.8 of push.
- Sets were sized from the average muscles of each pattern, then exercises chosen, and real volume was a soft warning (`select/validate-plan.ts:147`). The fallback repaired only novelty and weekly repeats (`fallback.ts`), so volume was out of band for 20 of 20 profiles. Now `select/rebalance.ts` moves sets (and, with no model, exercises) after the choice until volume is in band, within time and set limits.

### Reps, rest and time

- **Goal was not an input.** `repRange(role, phase)` and `restSeconds(role, phase)` (`phase.ts:11,16`) took no goal, so every goal got main 6 to 8 reps and 150 s rest. Now `GOAL_REPS` and `GOAL_REST` in `config.ts`.
- A plank was prescribed `2 / 10 to 15` and logged in seconds, so the app showed a 10 to 15 second target (`logging` 6 of 20 right). Now a hold is `2 / 20 to 40 seconds`. `logging` comes from the bank's equipment and three timed ids (`lib/logging/kind.ts`); `side-plank-hip-dip` and `stability-ball-plank-rocking` are repeated, not held.
- `estimateMinutes` is sound (`plan/time.ts`). Trimming removes isolation and accessory work only; main, secondary and core are never touched (`time.ts:21`; the test `a 30-minute session cannot fit its protected slots` documents it). Before the rest caps (problem 9), an intermediate strength profile with 30-minute sessions got days of 42 minutes with the warm-up (40% over); hypertrophy got 34. The eval's 30-minute profiles pass because fat-loss and general-fitness rests are short.

### Injuries, equipment and variety

- Equipment and injury filters apply twice (pool filter, then a validator recomputed from the bank, `validate-plan.ts`); both held for 20 of 20 profiles. `INJURY_BLOCKS` covers every bank `contra` tag (`config.ts:8-17`, `UNBLOCKED_BY_DESIGN` is empty). The table is only as good as the bank tags: a hip injury blocks only deep knee flexion, `other` blocks nothing ([coach.md](coach.md)).
- Six consecutive blocks of one intermediate profile repeated 17%, 7%, 3%, 14% and 10% of exercises from the previous block, with 128 different exercises across the six. Variety is not a problem.
- `NOVELTY_MIN = 0.6` applies to everyone (`config.ts:24`). Changing six of ten rotating slots monthly interrupts a beginner's practice of the lifts that make beginners progress. Not changed (the product says variety is a goal); proposed below.

### Adaptation and the ledger

- `adapt` reads adherence, effort, session length and skip rates and turns them into five adjustments (`plan/adapt.ts`), with plain-word reasons (`adaptReasons`). Code decides, the model does not.
- It was blind to a break: two missing weeks and two missing months both read "adherence below 0.7", the bonus day dropped, nothing else. A returner got a full-volume block. The frontend knows long breaks (`isLongBreak`, 14 days); the coach did not.
- The coach never read set data (`history/facts.ts` used only `sessions`). `Facts.stalledExerciseIds` was initialised to `[]` and never filled (`facts.ts:72`), so `adapt.forceRotate` and stall rotation were dead. Now filled from `session_sets` (rule under Review fixes).

### Prompt and model path

- **The model was asked to fix something it could not.** `generateBlock` accepted an answer only with zero violations, soft ones included (`model/generate.ts:215`). Almost every real answer had a soft `volume` violation, which depends on sets the model cannot change. A normal run made up to three calls (test `only soft violations after three attempts`), tripling cost and latency, then shipped the third answer with warnings. Now volume is rebalanced in code inside the loop.
- **No effort setting** (`model/llm.ts:49-57`): Claude Sonnet 5.5 ran adaptive thinking at its default effort (`high`), and thinking tokens count against `max_tokens`, which was 4096 for an answer of 1.5 to 2k tokens. A constrained choice among ranked candidates does not need that, and the cap invited truncation (`max_tokens` is one retry reason).
- **The user message was 2.9 times its useful size.** It sent all 50 equipment keys, a `summary` repeating the other fields (`prompt.ts:64-81`), every candidate as an object with id, name, `novel` and `anchor` (`prompt.ts:55`), and the full list for slots with one candidate. 17.7k characters for a 4-day profile, resent on every retry.
- **System prompt.** The hard rules (candidates only, one per day, 60% novelty) were enforced but not stated; "aim to change most of the slots" asked for something the validator checks; no self-check; no progression guidance; a long counter-example in the briefs paragraph.
- **Schema.** `buildToolSchema` constrains choices with a per-slot `enum` and `additionalProperties: false`. `checkToolInput` repeats every rule by hand because the API does not enforce enums and lengths for a non-strict tool (`schema.ts:90`). `strict: true` is not set: the schema uses `maxLength`, `minItems` and `maxItems`, which strict tool use does not support, so enabling it without a measured run risks a 400 on every request (fatal, straight to the fallback). Not changed.
- **Failure path.** Retries quote the violations and rejected choices (`retryMessage`), a 4xx goes straight to the fallback, 429 and 529 back off without counting, and `MAX_RUN_INPUT_TOKENS` caps the run. Sound, except a retry resends the whole user message.
- **Caching: not added, on purpose.** Render order is tools, system, messages. The tool schema carries per-slot enums, so it differs per person and the system prompt after it never hits across people. Within a run, a breakpoint on the user message would hit on a retry at 0.1x input, but a write costs 1.25x on every first call and retries are now rare. Break-even is a retry rate above about one in four. Add `cache_control` on the first user message only if you measure a higher rate. The system prompt is about 1.1 to 1.5k tokens, near the minimum cacheable size.

The deterministic fallback never breaks a hard rule, costs nothing and gives the same plan for the same input. It writes no briefs or note, cannot read free text (`athlete_notes`, `session_notes`), does not weigh favourites, and breaks ties by a seeded draw, not by fit. Those three are the model's real contribution, so the prompt spends its words there.

## Ranked problems

By what a person would notice first. "Fixed" means a unit test and a validator that moved.

| # | Problem | Evidence | Status |
|---|---|---|---|
| 1 | Goal ignored: all goals got the same reps and rest | `phase.ts:11,16` | Fixed: `GOAL_REPS`/`GOAL_REST`, `rep_rest` 6/20 to 20/20 |
| 2 | Real weekly volume out of band for every profile | `validate-plan.ts:147` | Fixed in part: `rebalance`, `volume` 0/20 to 15/27 (rest is equipment, time, the set caps and the injury guard) |
| 3 | Model asked three times for a volume fix it cannot make | `generate.ts:215`, test `only soft violations after three attempts` | Fixed: rebalance inside the loop, a soft `volume` miss never triggers a retry (a test: one attempt); unmeasured on the real model |
| 4 | Days in an order a coach would not write | `split.ts:45` | Fixed: `order` 10/20 to 27/27 |
| 5 | Planks and hollow holds prescribed as 10 to 15 reps | `schedule.ts`, `logging` 6/20 | Fixed: seconds, `logging` 27/27 |
| 6 | Five and six training days not honoured | `split.ts:123` | Fixed: own splits, `days` 18/20 to 27/27; the fifth day of the 5-day split is plain "Legs"; core days never exceed the minimum asked for and a week never has more than 6 training days |
| 7 | Deload only a label; no progression; `progression.ts` unused | `phase.ts:25`, `schedule.ts:70` | Data fixed (`week_plan` and one adaptations line), `deload` 0/20 to 27/27; the app does not show it; `progression.ts` deleted |
| 8 | Stall rotation dead | `facts.ts:72` | Fixed from set data, then tightened in review (build weeks, last 8 weeks, never an anchored main lift, at most 3 a block) |
| 9 | 30-minute strength or powerbuilding days run 40% over | `time.ts:21` | Reduced: rests capped at 45 minutes or less (a 45-minute strength day fits; a 30-minute one runs about 3 minutes over and the block says so) |
| 10 | Bodyweight-only people get no pulling, rear delt, biceps or hamstring work | `report.md`, bank contents | Disclosed (`equipment_gap`); data fix is a proposal |
| 11 | Long break gets a full block; beginners rotate 60% monthly; `experience`, `fatigue`, `unilateral` unused | `adapt.ts`, `config.ts:24` | Fixed in part: a return (adherence under 0.7 and 14 or more days away) starts at 0.7 of the sets; beginner and returning mains are stable lifts (uses `fatigue` and `unilateral`); beginners still rotate 60% (proposal) |
| 12 | Prompt: user message 2.9x useful size, default effort, 4096 token cap, rules unstated | `prompt.ts:55-81`, `llm.ts`, `config.ts:40` | Rewritten: unmeasured |

## The eval

`coach/evals/` (see also [coach.md](coach.md)):

- `profiles/*.json`: 27 named profiles. Beginner to advanced; all six goals; 2 to 6 days and two flexible ranges; bodyweight only, home dumbbells and full gym; each injury tag; 30 and 90 minute sessions, including a 30-minute strength lifter whose days cannot fit; two returning profiles (a long break, and four weeks away with the last workout 28 days ago, so week 1 starts lighter); a brand-new person; a profile avoiding seven pieces of equipment; one with three earlier blocks and a bad last block (low adherence, very hard sessions, skipped and stalled lifts) so adaptations show; all three phases.
- `validators.ts` and `standards.ts`: 17 pure functions, each with a passing and a failing unit test on a hand-made bank (`validators.test.ts`), each marked independent or a consistency check. The injury list, isolation patterns, time formula, week limit and beginner main lifts live in `standards.ts`, not read from the planner.
- `run.ts` and `report.ts`: generate, score, write `report.md`. `generate.ts` builds earlier blocks first so a ledger is real. `replay.ts` runs a recorded answer through the real `generateBlock` with a fake client (no network).
- `judge.ts` and `rubric.md`: the opt-in live judge. Six criteria scored 1 to 5 with a justification, strict JSON. The old prompt it compares against is in `coach/fixtures/legacy/prompt-2.0.2/`.

Tests fail when `report.md` is stale, when the profile count or the three pass counts in this file stop matching it, when an independent validator fails anywhere except the one named failure, and when volume, frequency or push-pull fall below their floors (45%, 75%, 80%).

## Prompt work

`coach/model/prompts/system.md` and `coach/model/prompt.ts` (`PROMPT_VERSION` is now `coach-3.3.2`).

- **Hard rules stated once** (candidates only, none twice a day or over twice a week, at least 60% of rotating slots changed), with a note that code enforces them and an answer that breaks one is sent back. Judgement rules follow in order: the athlete's notes, progress, variety, favourites.
- **Progression from last time.** `coach/history/sets.ts` (`loadSetHistory`, `lastTimeFor`) reads `session_sets` and gives each candidate a one-line `last_time` summary ("3 sets, top 60 kg x 8 (RPE 8)"). The prompt says to keep an exercise the athlete is progressing on when the 60% rule allows, to move away from a stalled one, and to use the line in a brief (add a rep until the top of the range, then the smallest load step). The fallback uses the same stalled list through `adapt`.
- **A self-check list** at the end, no repeated rules.
- **Smaller user message.** The equipment list and `summary` are gone. Candidates are an id to name object, best first, so the model can judge "same grip or equipment", with the `novel` ids listed apart. A slot with one candidate is `fixed`, name only.
- **Model settings** (`config.ts`): `MODEL_EFFORT = 'medium'` (override with `COACH_EFFORT` = low, medium, high or off), `MAX_OUTPUT_TOKENS = 8192`, `REQUEST_TIMEOUT_MS = 120000` (the call is not streamed, so it must outlast a full answer). The model is unchanged (`claude-sonnet-5-5`): no measurement shows another is better.

Size in characters. Tokens are about characters over 3 for the conservative estimate in `config.ts` `CHARS_PER_TOKEN`, over 4 for ordinary English. The tool schema did not change.

| Request part | Before (`87abf3a`) | After | Change |
|---|---|---|---|
| System prompt | 3,697 | 4,534 | +23% |
| User message, 4-day gym profile | 17,681 | 14,146 | -20% |
| User message, 2-day home dumbbells | 6,091 | 5,072 | -17% |
| Tool schema, 4-day gym | 5,629 | 5,629 | 0 |
| **Whole request, 4-day gym** | 27,007 (9.0k tokens at /3, 6.8k at /4) | 24,309 (8.1k at /3, 6.1k at /4) | -10% |

The names cost about 3.5k characters of the user message (without them the first draft was 10,610, 40 percent smaller than before). They stay so the model can judge whether two choices in a day share a grip or equipment. `judge.test.ts` holds the new user message, names included, to at most 85 percent of the old one. The assembled request for two profiles is a snapshot in `coach/fixtures/prompt/` (`coach/model/prompt.snapshot.test.ts`); any change to the prompt, schema or planner shows as a diff. `UPDATE_SNAPSHOTS=1 npm run test:coach` accepts a deliberate change.

Not done on purpose:

- `strict: true` on the tool: risk of a 400 with no way to measure.
- Removing candidate ids from the user message in favour of the tool enums: saves another 4k characters but changes how the model reads the task, so it needs the A/B below.
- Prompt caching (above) and a different model.

## Review fixes

A review of the first pass found nine problems.

1. **Stall detection** (`history/sets.ts`, `facts.ts`, `candidates.ts`). A stall needs at least four sessions of the exercise from build weeks of the last 8 weeks, with the best set of each of the last two no better than every one before. Deload weeks come from the stored schedule (`deload_weeks`) for the ending block and from the `blocks` row (`from_date`, week 4) for older ones; a session that cannot be placed in a block is ignored. An anchored main lift is never rotated for a stall, at most 3 stalled exercises are rotated per block, and the person is told only about those rotated.
2. **Model retry** (`model/generate.ts`). An answer is sent back only for a schema error, a hard violation, `novelty` or `weekly_repeat`. A soft `volume` miss stays a warning (a test: an unreachable band is one attempt).
3. **Model settings.** Request timeout 120 s, `COACH_EFFORT` override, one log line per run (attempts, last stop reason, tokens), a fallback logged at warn level, candidates sent as id to name.
4. **Judge.** The estimate counts a generation at all its attempts; the run asks for one attempt when the budget left is below a worst-case call; a failing profile is recorded with no score; the comparison and real cost always print. Every gate is unchanged.
5. **Beginners, returners, split.** Stable main lifts for beginners and returners. A return (adherence under 0.7 and last workout 14 or more days ago) starts at about 0.7 of the sets with bands scaled to match, and says so. Core days never exceed the minimum asked for and a week has at most 6 training days unless 7 were asked for. "Legs B" without a "Legs A" is now "Legs".
6. **Rebalance.** Set caps, the spread, no flye or lateral-raise top-up for strength and powerbuilding, the budget rule for moves, the swap guard (an anchored slot is never swapped) and the injury guard, each with a test. The fallout is the lower `volume` rate above.
7. **Disclosure** (`plan/adapt.ts` `blockReasons`). The block stores `equipment_gap`, `shorter_sessions_limit`, `returning_lighter` and a `deload_week` line in `adaptations`. Strength and powerbuilding rests are capped at 45 minutes or less (the old test that pinned a 45-minute overrun was rewritten). The copy says "workout" and "workout length setting" (the glossary's words; an existing test forbids "session" there). A returning person is told "the sets listed are about 7 in 10 of a full week, so add a set where it feels easy from week 2", because the app shows one prescription for the whole block. Every block has a deload week, so every block has at least one line and the "What changed and why" card shows at the start of every block (for two weeks); the app needed no change.
8. **Validators.** Independent or shared, headline on the independent ones only, simulated table kept apart, `HOLD_WINDOW`, `Record<Goal, GoalStandard>`, a window test.
9. **Loose ends.** `plan/progression.ts` deleted; old prompt moved to `coach/fixtures/legacy/prompt-2.0.2/`; tests that compare `report.md` with a fresh render and check the numbers in this file; an eval profile for a brand-new person; [coach.md](coach.md) updated.

Deferred: a single `buildSchedule` factory and an injectable today and time zone (Groups 6 and 8).

## What is unmeasured

The model-path improvement is **unmeasured**. Everything above about the prompt is a design argument, not a result. Unmeasured in particular:

- whether the model follows the progression guidance;
- whether `medium` effort and 8192 tokens change quality or cost;
- whether the smaller user message loses anything;
- whether first-attempt acceptance improved (expected yes, because volume no longer causes retries);
- how many tokens a run really uses.

Ratings on the model path are also **unmeasured**. The `preferences` validator and the two rated profiles score the deterministic planner only. No simulated answer exists for a rated profile, so its `preferences` column in the model-path table reads `n/a`. A live run with rated profiles must show whether the model prefers `liked` and avoids `disliked` candidates, and how often the code's disliked repair (`repairDisliked`, a `disliked_repaired` warning per slot) moves a pick. A validator that applies to no profile of a table prints `n/a` in its pass-rate row, not 0%.

No key was available and spending is not approved, so nothing here called the API. Run these from a shell where you set `COACH_API_KEY` yourself (the eval never reads `.env`):

```bash
git checkout feat/pp-55-coach-quality   # or the commit that merges it

# 1. Free: see the estimate, spend nothing (no --yes-spend)
npm run coach:eval -- --judge

# 2. Judge the deterministic plans (measures the planner as the model sees it: 27 judge calls)
npm run coach:eval -- --judge --yes-spend --max-usd 2

# 3. The before/after of the prompt. Asks the model for a block per profile with each
#    prompt, then judges both. `before` = the system prompt and user message of 87abf3a
#    (kept in coach/fixtures/legacy/prompt-2.0.2/), `current` = this branch.
npm run coach:eval -- --judge --yes-spend --max-usd 17 --prompt-a before --prompt-b current

# 4. Same, for one system prompt file against another, with the current user message
npm run coach:eval -- --judge --yes-spend --max-usd 15 --prompt-a path/to/old.md --prompt-b coach/model/prompts/system.md
```

`--case <name>` runs one profile. Every live run:

- prints its estimate first and refuses to start if the worst case is above `--max-usd` (a generation counts at its 3 attempts, each re-sending its input and writing its output cap);
- asks for a single attempt once the budget left is below one worst-case call;
- stops mid-run if the real spend passes the cap;
- records a failing profile with no score instead of losing the rest;
- always prints the comparison and the real cost;
- never runs in CI or inside a test, and not without `--yes-spend`.

With two prompts it prints one table: the mean of each rubric criterion, the hard-validator pass rate on the model's plans, model attempts per plan, plans that fell back to the planner, and cost, with a delta column. Run 3 twice a few days apart before trusting a delta under half a point; the judge is a model too. Judge scores recorded before the judge went through the provider seam (it then forced a JSON schema at low effort and used the SDK's own retry) are not strictly comparable to later ones. The judge now runs at the provider's default effort, with `tool_choice` auto and one retry of its own.

Estimated cost, printed by the commands with no key and no spend (Sonnet 5.5 at $2 in and $10 out per million tokens, the price table of the claude-api skill dated 2026-11-03, 3 characters per token so input is overestimated; verify the current price list):

| Run | Calls | Typical | Worst case |
|---|---|---|---|
| 2 | 27 | $0.28 | $0.50 |
| 3 | 108 (27 profiles x 2 prompts x one generation and one judge call) | $2.29 | $16.51 |

Run 3 needs `--max-usd 17` and is refused at the default cap of 2. The worst case counts all three attempts of every generation writing its full output cap; the run stops at the cap anyway. Use `--case` for a cheaper first look. Thinking tokens bill as output, so a high effort can run past the typical figure.

The report cannot tell whether the briefs read well in the app or whether people train better on these blocks. Those need people.

## Proposals not done

In the order to do them.

1. **Show and apply the week plan in the app.** Read `week_plan`, show week 4 as lighter (sets x0.6, load x0.9), and give each exercise a next-target line from the last logged set (the double-progression rule from `plan/progression.ts` is in git history). The coach has the data and states the week-4 rule in one line of the "What changed and why" card. Frontend work.
2. **Scale the bands with weekly time, or tell the person.** A 30-minute, three-day person cannot reach the bands. The block says some workouts run long (`shorter_sessions_limit`); lowering the bands for short weeks is a product decision.
3. **Trim protected slots for short sessions.** When a day is still over after trimming, cut core to one slot, secondary and main to the minimum sets (`time.ts:21`). The 30-minute strength case still overruns by about 3 minutes (`skeleton.test.ts` pins that).
4. **Bodyweight exercises in the bank.** A floor row variant (towel or table row), prone Y raise, Superman, reverse snow angel, Nordic hamstring curl negative, single-leg glute bridge. Then `npm run gen:exercise-ids`. Moves several validators for two profiles.
5. **Beginners rotate fewer slots** (`NOVELTY_MIN` 0.3) and keep main lifts for two phases. The long-break rule and stable beginner mains are done.
6. **Use `fatigue` and `unilateral` in ranking** beyond the beginner mains: low fatigue first for sessions of 45 minutes or less, unilateral to fill an imbalance.
7. **Price the work of a set from its reps** in `plan/time.ts` (40 seconds whatever the reps today). The independent time check fails one profile because of it.

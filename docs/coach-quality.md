# Coach quality

How the planner is measured, what still fails and what nobody has measured. The pipeline is in [coach.md](coach.md).

## Results

27 profiles, 17 validators, run against the deterministic planner (`--fallback-only`, also what a model run falls back to). Regenerate with `SPOTTER_NO_DOTENV=1 npm run coach:eval`. `coach/evals/report.md` has every per-validator number; a test fails when it is stale.

Validators are split by `independence` in `coach/evals/validators.ts`:

- **Independent** (11): judged against a standard written apart from the planner (`coach/evals/standards.ts`, the app's `parseSchedule`, the exercise bank). The planner can fail these.
- **Consistency checks of shared logic** (6): they apply the planner's own bands, muscle credit, logging kind, novelty rule or disliked-pick rule. A pass shows the plan agrees with itself, not that it is right.

The headline counts only the independent checks.

| | Passed |
|---|---|
| **Independent checks (headline)** | **254/255** |
| Consistency checks of shared logic | 95/116 |
| All checks | 349/371 |

Do not read the headline as "good". The windows in `coach/evals/standards.ts` were written by the author of the planner tables: the widest range still called right for each goal. A coach should read that file and move any that look wrong.

A **simulated** model answer replayed through `generateBlock` (`coach/fixtures.ts` `modelAnswer()`, `recorded/simulated/`) fills a separate report table marked "SIMULATED answers, plumbing only". It tests plumbing and validators, not model judgement, and stays out of the headline.

### What still fails

| Failure | Profiles | Cause |
|---|---|---|
| time_budget (independent) | `intermediate-fatloss-3to4d-gym-flex` | The planner counts a fixed work time per set whatever the reps; a 12 to 15 rep set takes longer. Fix: price work from reps in `plan/time.ts`. A test pins this single failure. |
| Bodyweight equipment | `beginner-fatloss-3d-bodyweight-30min`, `intermediate-hypertrophy-4d-bodyweight-bar` | The bank has no floor or doorway pulling, rear-delt, biceps or hamstring work. The planner drops those slots and says so (`equipment_gap`). Fix is data in `data/exercises.json`. |
| Sessions that cannot hold the bands | `intermediate-general-3d-gym-30min`, `intermediate-strength-3d-gym-30min` | Too little weekly time for ten muscle groups. The block says so (`shorter_sessions_limit`). Volume, frequency and push-pull miss. Product decision: scale the bands with weekly time, or tell the person (today). |
| Isolation caps and the injury guard (volume only) | several | One band missed by a few sets: a day is full or a cap stops the top-up. |
| Two days at home with dumbbells and a bench | `beginner-general-2d-home-dumbbells`, `intermediate-maintenance-2d-home` | Hamstrings on one day only: small hinge pool, no leg curl. |

The volume drop against earlier runs is deliberate: caps on sets per exercise, no fly or lateral-raise top-up for strength, no top-up of an injured region. Misses that equipment or time cause now show as misses.

## Known weaknesses

- Selection ranks by novelty, rating and recency, then a seeded draw. `fatigue` and `unilateral` in the bank are read only for beginner and returning mains.
- `experience` scales the volume bands only. Sets per exercise, rep ranges and exercise choice are the same for a beginner and an advanced lifter.
- `NOVELTY_MIN` applies to everyone. Rotating most slots every block interrupts a beginner's practice of the main lifts. The product treats variety as a goal.
- The coach computes no progression across weeks. The schedule carries the week-1 prescription and `week_plan`; the app scales the sets of a lighter week from it, and nothing raises them across build weeks. The load does progress, in the app: the suggested weight (`frontend/src/utils/progression.ts`) applies double progression to last time's sets and the deload week's `load_multiplier` ([ux/card-variants.md](ux/card-variants.md), "Suggested weight"). It sees one workout per exercise, so a miss keeps the weight and never lowers it; the coach's stalled list (`stalledExercises`) stays the answer to a lift that stops moving.
- The injury table is only as good as the bank's `contra` tags ([coach.md](coach.md) "Choosing exercises").
- The deterministic fallback writes no briefs or note, cannot read free text, ignores favourites beyond ranking and breaks ties by a seeded draw. Those are the model's real contribution, so the prompt spends its words there.

## Decisions on the model path

- **Volume is fixed in code, not by retry.** The model cannot change sets, so a soft `volume` miss never sends an answer back. `rebalance` runs inside `generateBlock`.
- **Effort.** `MODEL_EFFORT` defaults to `medium` (`COACH_EFFORT` overrides). Thinking tokens count against `max_tokens`, so the output cap is `MAX_OUTPUT_TOKENS` and the timeout is `REQUEST_TIMEOUT_MS` (the call is not streamed). All in `coach/config.ts`.
- **`strict: true` on the tool is not set.** The schema uses `maxLength`, `minItems` and `maxItems`, which strict tool use does not support, so enabling it unmeasured risks a 400 on every request. `checkToolInput` repeats the schema rules by hand for the same reason.
- **No prompt caching.** The tool schema holds per-slot enums, so it differs per person and the system prompt after it never hits across people. A breakpoint on the user message pays off only above a retry rate of about one in four, and retries are now rare. Measure the rate before adding `cache_control`.
- **User message size.** Candidates are an id to name object, best first, so the model can judge "same grip or equipment". A slot with one candidate is `fixed`. `coach/evals/judge.test.ts` holds the message to at most 85 percent of the legacy one. The assembled request for two profiles is a snapshot in `coach/fixtures/prompt/` (`coach/model/prompt.snapshot.test.ts`); `UPDATE_SNAPSHOTS=1 npm run test:coach` accepts a deliberate change.

## The eval

`coach/evals/`:

- `profiles/*.json`: named profiles covering beginner to advanced, all goals, 2 to 6 days, bodyweight to full gym, each injury tag, 30 and 90 minute sessions, returning and brand-new people, long avoid lists, exclusions, ratings, and a person with a bad last block so adaptations show.
- `validators.ts`, `standards.ts`: pure functions, each with a passing and a failing unit test on a hand-made bank. The injury list, isolation patterns, time formula and beginner main lifts live in `standards.ts`, not read from the planner. `standards.test.ts` checks every `GOAL_REPS` and `GOAL_REST` cell sits inside its window.
- `run.ts`, `report.ts`: generate, score, write `report.md`. `replay.ts` runs a recorded answer through the real `generateBlock` with a fake client.
- `judge.ts`, `rubric.md`: the opt-in live judge, six criteria scored 1 to 5.
- `record.ts`, `recordings.ts`: the opt-in recording of real runs and their offline replay ("Recorded real runs" below).

Tests fail when `report.md` is stale, when an independent validator fails anywhere except the one named failure, and when volume, frequency or push-pull fall below their floors (`coach/evals/run.test.ts`). The counts written in this file are copied from `report.md` by hand: update them when the report changes.

## What is unmeasured

No run has called the live model, so these are design claims:

- whether the model follows the progression guidance in the prompt;
- whether `medium` effort and the token cap change quality or cost;
- whether first-attempt acceptance improved (expected, since volume no longer causes retries);
- how many tokens a run uses;
- whether the model prefers `liked` and avoids `disliked` candidates, and how often `repairDisliked` moves a pick. The `preferences` validator scores the deterministic planner only; a validator that applies to no profile of a table prints `n/a`.

The report also cannot tell whether briefs read well in the app or whether people train better on these blocks. Those need people.

Run the live commands from a shell where you set `COACH_API_KEY` yourself (the eval never reads `.env.local` or `.env.production`). Without `--yes-spend` a command prints its estimate and stops.

```bash
npm run coach:eval -- --judge                                      # estimate only
npm run coach:eval -- --judge --yes-spend --max-usd 2              # judge the deterministic plans
npm run coach:eval -- --judge --yes-spend --max-usd 17 --prompt-a before --prompt-b current   # prompt A/B
```

`before` is the legacy prompt in `coach/fixtures/legacy/prompt-2.0.2/`; `--prompt-a` and `--prompt-b` also take a system prompt file path. `--case <name>` runs one profile. The guards are in [coach.md](coach.md) "Plan quality and the eval". The estimate counts every generation at its worst case (3 attempts, full output cap), so an A/B over all profiles needs a higher `--max-usd` than the default and is refused below it. Run an A/B twice a few days apart before trusting a delta under half a point: the judge is a model too.

### Recorded real runs

`--record` asks the configured provider and model (`COACH_PROVIDER`, `COACH_MODEL`, `COACH_API_KEY`) for one block per profile and saves `coach/evals/recorded/<provider>/<model>/<profile>.json`: every call's raw `submit_block` answer (or, for a failed call, only its HTTP status), with the provider, model, `PROMPT_VERSION`, the hash of the user message, date, attempts, stop reasons, input and output tokens, and the cost in USD (`coach/model/prices.ts`, or the `COACH_PRICE_*` variables). It **spends money**, behind the judge's guard: an estimate first, nothing runs without `--yes-spend` and a key in the shell, never in CI, and it stops at `--max-usd` (default 2). All profiles at the worst case are above the default cap: run it without `--yes-spend` to see the worst case, then set a cap above it on purpose, or record one profile with `--case <name>`. Failed profiles are printed at the end as `--case` commands.

```bash
npm run coach:eval -- --record                                     # estimate only
npm run coach:eval -- --record --yes-spend --max-usd <n>           # spends money: one block per profile, <n> above the printed worst case
```

Commit the files. Every offline `coach:eval`, the one CI runs, replays them through `generateBlock` with a fake client that returns the recorded calls in order, and writes a section per provider and model in `report.md`: fallback rate, hard-validator failures per validator, retries, tokens and dollars per plan, and the recording's date and prompt version. A recording is stale when its `PROMPT_VERSION` or user-message hash differs from what the current code sends, or when the replay asks for more calls than were recorded. Stale profiles are named on their own line and left out of the fallback rate and the validator counts; CI does not fail for them. Record again after a prompt change. Each profile is recorded once, so the numbers are a sample, not a quality score: compare models only across repeated recordings.

## Proposals not done

In the order to do them.

1. **Show and apply the week plan in the app.** Done: the app scales each week's sets by `week_plan` and marks the deload week as lighter on Today and Plan (`frontend/src/utils/weekPlan.ts`). Still open: a next-target line per exercise from the last logged set.
2. **Scale the bands with weekly time, or tell the person.** Product decision.
3. **Trim protected slots for short sessions** when a day is still over after trimming (`plan/time.ts`). `skeleton.test.ts` pins the current overrun.
4. **Bodyweight exercises in the bank:** a floor row variant, prone Y raise, Superman, reverse snow angel, Nordic curl negative, single-leg glute bridge. Then `npm run gen:exercise-ids`.
5. **Beginners rotate fewer slots** and keep main lifts for two phases.
6. **Use `fatigue` and `unilateral` in ranking** beyond the beginner mains.
7. **Price the work of a set from its reps** in `plan/time.ts`. The independent time check fails one profile because of it.

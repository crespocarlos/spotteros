# Coach

The training block generator, the profile it reads and the data it learns from. [architecture.md](architecture.md) has the overview; [coach-quality.md](coach-quality.md) has the eval results.

## Training profile

- The profile lives in typed columns of `preferences` (`experience`, `goal`, `days_min`, `days_max`, `session_minutes`, `equipment_json`, `avoid_equipment_json`, `injuries_json`, notes, `equipment_catalog_size`). `preferences_json` is kept for rollback and no longer written or read.
- The rules are in SQL only: `validate_profile()` and `save_profile()` in `db/migrations/000_schema_v1.sql`. The frontend calls `save_profile(mode, profile)` through `data.ts` (modes `submit`, `update`, `resubmit`). `db/tests/profile.test.ts` checks it against `db/tests/fixtures/profile-cases.json`.
- `lib/profile/row.ts` (`rowToProfile`) is the only JavaScript that reads the columns. The generator uses it.
- `equipment_catalog_size` is the item count of the equipment list when the profile was saved. When the catalog grows, `enrollment()` returns `equipmentOutdated: true` until the person saves the form again. Adding items needs a migration: `node db/gen-equipment-migration.ts --next`. The form's list (`frontend/src/constants/equipment.ts`) is `data/equipment.json`, which the build replaces with the merged list (the `instance-equipment` plugin in `frontend/vite.config.ts`): there is no copy to keep equal.

## Exercise bank

`data/exercises.json` is the curated bank, reference data and not per-user data. A deployment adds entries or overrides names, cues and guidance in `instance/exercises.json` (and items in `instance/equipment.json`) without editing it ([instance/README.md](../instance/README.md#your-own-exercises-and-equipment)). `lib/catalog/load.ts` (`loadBank`, `loadEquipment`) is the one reader that merges them; the coach's `loadBank` (`coach/bank.ts`) also runs the validator on the result and stops on an error. The coach ignores each entry's `guidance`: guidance reaches the app through `exercise_guidance` ([guidance.md](guidance.md)), never through the schedule or the prompt. A schedule exercise carries only its bank `id`.

- Vocabulary and semantic rules: `scripts/exercises/vocab.ts`. Validate with `npm run validate:exercises`; `npm run test:scripts` runs the validator and coverage tests.
- `id` is immutable once published. A historical or alternative name goes in `aliases`, never in a second entry.
- `equipment` means ALL listed keys are required; alternatives are separate entries. Cardio keys and `no_equipment` are never requirements. A bodyweight exercise uses `[]` or `["floor_mat"]`.
- `video_id` stays `null` until a person has checked an id. Verified videos live in `guidance.videos`.
- `scripts/exercises/legacy-names.json` freezes the names used in earlier blocks. `npm run gen:exercise-ids` fails when a name matches no entry or a label is shared by two entries.
- `contra` tags mark injury conflicts. `CONTRA_RULES` in `vocab.ts` enforces the mechanical ones. `lumbar-load` covers external load through a squat or hinge, straight-leg raises and sit-ups (supported hip thrusts and glute bridges are untagged). `shoulder-extension-loaded` covers presses lowered to the chest, dips and deep-stretch flyes. `overhead` covers arms loaded above the head, including every vertical pull.

## Schedule format

A schedule is JSON text in `schedules.content`. The `Schedule`, `Day` and `Exercise` interfaces in `frontend/src/types.ts` are the shape. `planToSchedule` (`coach/run/schedule.ts`) builds it from a plan.

- Fields beyond the display ones: per exercise `id`, numeric `sets`, `rep_min`, `rep_max`, `rest_s`, `muscle_groups`; per day `estimated_minutes`; per block `adaptations` (`{ code, text }[]` from `adaptReasons`, absent when nothing changed), `block_id`, `deload_weeks` and `week_plan` (`{ week, kind, sets_multiplier, load_multiplier }[]`; the app scales each exercise's sets by the week's `sets_multiplier` on read, rounded up with a floor of 1 like `deloadSets`, and multiplies the suggested weight of a deload week by `load_multiplier`: `frontend/src/utils/weekPlan.ts`, `frontend/src/utils/progression.ts`). For a hold, `rep_min` and `rep_max` are seconds and the prescription ends in `seconds`.
- `to_date` is `from_date` plus the block's weeks x 7 days, minus one.
- The app checks the shape at runtime (`frontend/src/utils/scheduleGuard.ts`, valibot). The newer fields are optional so an older block passes. A garbage value gives the `invalid_schedule` failure and the schedule error screen.
- A block saved before set logging (migration `005`, now part of the baseline) has no `id`. The app resolves the name through `frontend/src/generated/exercise-ids.json` (every bank name, alias and legacy name). Run `npm run gen:exercise-ids` after editing the bank; `--check` in `test:node` keeps it equal. It reads the template's bank alone: those blocks carry the template's names, and the file never diverges in a deployment.
- A `legacy` block (`blocks.source`) is history from before the coach (phase `volume`, so the next generated block is `intensity`). Enrichment adds one for a live `Workout N` schedule that has no block row. The Markdown in `coach/fixtures/legacy/` is synthetic test data.

## Pipeline

`coach/` is TypeScript with no build step: Node 22.18+ strips the types, imports use `.ts` extensions, only erasable syntax (no `enum`, no parameter properties), `import type` for types. Library code takes a `Db` (`query`, `tx`, typed in `coach/types.ts`) and never opens a connection; the CLIs do, through `lib/db/client.ts`. `coach/test-db.ts` builds a PGlite database for tests. **The only runtime user is `npm run coach:run`, the scheduled GitHub Action (daily, and, when turned on, every 30 minutes for first blocks). No Netlify function runs it.**

`coach/config.ts` owns every number: block length, splits' limits, rep and rest tables, time budget, volume bands (`data/coach-bands.json`, also read by the Progress charts through `frontend/src/stats/bands.ts`; `coach/config.test.ts` and `frontend/src/stats/bands.test.ts` fail when the two disagree), adherence and effort thresholds, retry and token limits. Change a rule there, not in the modules.

The coach writes each block in the deployment's `language`: the model's briefs and note, the day titles and reasons (`coach/i18n/`) and the exercise names (the translated catalogue). It stamps every language but English on the block as `language` (no stamp means English), and records the prompt as `coach-<version>+<language>` (`promptVersionFor`) ([i18n.md](i18n.md)). `coach:run` refuses to start while the deploy would refuse the catalog syncs (`catalogSyncProblems`), so a language change never reaches blocks before the screens.

The offline `coach:eval` checks the Portuguese the code writes: the `pt-br-ledger-adapt-4d` profile compares its day titles and reasons with the same block in English (the `language` validator), and `coach/i18n/i18n.test.ts` checks that Portuguese fits the brief and note limits. The model's Portuguese output is unmeasured until someone records a pt-BR run with `coach:eval -- --record` (paid), in a deployment whose `language` is `pt-BR` or for that profile.

Code decides, the model chooses:

1. **Facts** (`history/facts.ts`). Read from real logs of the stored, ending block, not the plan. Adherence is workouts logged in the block over planned ones (`days_min`..`days_max` clamped, times the weeks that ran). Skip rates come from `sessions.exercises_done`; a workout with no `exercises_done` is never counted as a skip. Durations of 0 or over 6 hours are excluded, as in the app. Without a stored block the last 28 days count against `days_min` a week.
2. **Adapt** (`plan/adapt.ts`). Facts become adjustments (early deload, extra accessory sets, shorter sessions, dropped exercises, no bonus day, a lighter returning block). `adaptReasons` writes the plain-language reasons the app shows as "What changed and why" at the start of the block. A return is adherence under `ADHERENCE_FLOOR` plus a long gap (`RETURNING_GAP_DAYS`): the block is built at about 0.7 of the sets with scaled bands, no bonus day, and says so (`returning_lighter`).
3. **Skeleton** (`plan/`). The split for the days asked, slots in a fixed role order (main, secondary, accessory, isolation, then exactly two core slots; no single-joint pattern before a multi-joint one), sets sized to weekly volume bands, rep ranges and rest by goal and phase (`GOAL_REPS`, `GOAL_REST`), a time budget per session, and the week plan. Phases rotate volume, intensity, variation. A block is `COACH_BLOCK_WEEKS` weeks (2 to 8, default 4); the last week is the deload and the rest build. Core days equal the minimum days asked, never more; a range adds one optional bonus day only while the week stays at 6 training days. Strength and powerbuilding sessions of 45 minutes or less cap rest (`SHORT_SESSION_REST_CAP`).
4. **Time.** Trimming removes isolation then accessory sets and slots. Main, secondary and core are never trimmed, so a short session can stay over budget; `buildSkeleton` warns (`time_trim`) and the block says so (`shorter_sessions_limit`).
5. **Candidates and repair** (`select/`). Up to six ranked candidates per slot. `repairSkeleton` drops slots nothing can fill (an `unreachable` warning; the block says `equipment_gap`).
6. **Choice.** The model (below) or the deterministic fallback.
7. **Validate** (`select/validate-plan.ts`). Hard rules reject a plan. Soft rules (`volume`, `novelty`, `weekly_repeat`) warn. To add a rule, add it there with a severity and a test.
8. **Rebalance** (`select/rebalance.ts`). Sets, and with no model also exercises, move until real volume is in band, each major muscle is on two days and pull is at least 0.8 of push, within set caps (4 per exercise, 3 for an isolation after a main lift), the time budget and the injury guard (an injured region is never raised above its band minimum). Strength and powerbuilding never top up chest or shoulders with flyes or lateral raises while a press is in the week.
9. **Save** (`run/persist.ts`).

Progression is not computed. The app starts each set from the last logged one, and the prompt tells the model to use the `last_time` line for an exercise. The deload is `week_plan`: in a deload week the app lists the scaled sets and says the week is lighter. The coach's `deload_week` adaptations line says what to expect ("Week 4 lists fewer sets; use a little less weight."); the app leaves that line out when it applies `week_plan`, because blocks saved before it phrased the deload as a ratio still to apply.

Beginner and returning people get stable main lifts (`isStableMain`): no dips, pull-ups, overhead presses, one-sided lifts or hip thrusts unless nothing else fits.

### Choosing exercises without a model

- **Pool filter:** pattern, role, equipment (all keys owned, none avoided), no `contra` tag blocked by the injuries (`INJURY_BLOCKS`), not excluded or often skipped. An empty `main` pool retries as `secondary`, then `accessory`. A pool under 3 entries warns `pool_starved`.
- **Anchors:** a `main` slot keeps the exercise the newest `coach` block used there (volume and intensity phases) while it is allowed. Legacy blocks never anchor. A stall never breaks an anchor. A main lift rated Not for me is not anchored again.
- **Rotation:** other slots avoid the exercises of the newest two blocks (a secondary may stay one extra block), re-admitting the least recently used until three remain. A stalled exercise is rotated out when its pool has another choice, at most `MAX_FORCED_ROTATIONS` per block.
- **Ranking** (`rankKey`): not used recently, then the person's rating, then least recently used, then most `variation` tags different, then id. Novelty comes first, so a liked exercise never jumps the rotation.
- **Fallback** (`chooseDeterministic`): best-ranked candidate, ties broken by a generator seeded with `seedFor(userId, blockNumber)` and the slot. It skips exercises already in the week, then repairs novelty and weekly repeats with at most 50 swaps. A volume miss stays a warning. It throws `NoValidPlanError` only for a hard violation.
- **Injury gaps:** the table is only as strong as the bank's `contra` tags. A knee-extension machine is allowed under a knee injury, hinges, abductors and single-leg work under a hip injury, and `other` blocks nothing. The `avoid_note` and the model's prompt cover the rest.

### The model step

`generateBlock` (`coach/model/generate.ts`) is the only place a model is used. It chooses one exercise per slot and writes a brief per day and a note for the block.

1. Build the user message (`coach/model/prompt.ts`).
2. Call the model with one `submit_block` tool (`coach/model/llm.ts`). `tool_choice` is `auto` because a forced tool is a 400 on current Sonnet and Opus models, so an answer without the call is rejected and retried.
3. Check the answer against the tool schema (`schema.ts`), then `validatePlan`.
4. Retry up to `MAX_ATTEMPTS`, quoting the violations and the rejected choices.

The tool schema holds an enum of candidate ids per slot, so the model cannot name an exercise outside the list. Anchored slots and slots with one candidate are filled by code. An answer is sent back only for a schema error, a hard violation, `novelty` or `weekly_repeat`. A soft `volume` miss is kept as a warning because sets are sized in code after the choice.

When the model fails every attempt, cannot be reached or leaves a `novelty` or `weekly_repeat` violation, the fallback supplies the choices and the result records `fallbackUsed` and `fallbackReason`.

| Event | Behaviour |
|---|---|
| 429 or 529 | Retried after 2 s then 8 s; not an attempt |
| 400, 401, 403, 404 | Not retried; straight to the fallback with the reason |
| `MAX_RUN_INPUT_TOKENS` | The run stops asking once another call would pass it |
| `COACH_EFFORT` | `low`, `medium` (default), `high`, `off` (send none) |

Each run logs attempts, last stop reason and tokens. A fallback logs at warn level. The result carries `model`, `promptVersion`, `inputHash`, `usage`, `attempts`, `stopReason` and `warnings`.

- **Dry run:** `npm run coach:generate -- --user <person> [--fallback-only] [--model <id>]` prints one JSON object and writes nothing. `--fallback-only` needs no key.
- **No setup:** `npm run coach:generate -- --fallback-only --profile <name>` plans for an eval profile (`coach/evals/profiles/`) through `planCase` (`coach/evals/generate.ts`) and prints exactly the plan `coach:eval` scores: the eval's 4-week block, whatever `COACH_BLOCK_WEEKS` is. The JSON is the `--fallback-only` shape with `profile` and `description` in place of `person`. It reads no `DATABASE_URL`, opens no connection and ignores `COACH_PROVIDER`. `--profile list` prints the names and exits 0, with or without `--fallback-only`; an unknown name prints them and exits 1. `--user` is refused with it, and so is a profile run without `--fallback-only`: a model plan for a profile spends money, which `coach:eval -- --judge` guards. A flag value that is missing or starts with `--` is an error.
- **Not in the prompt on purpose:** sets, reps, rest, volume bands, time budgets, the deload and the stall rule. Code decides and tells the model only the result in `facts`. `coach/model/prompts/system.md` states the hard rules once, then how to decide within them. The model is never asked what changed since the last block, because the input does not carry the previous block.
- **Untrusted text:** the athlete's notes and pending session notes go only inside `<athlete_notes>`, `<athlete_remarks>` and `<prior_block_notes>` with `<` and `>` escaped. The `athlete` object has no free text. The previous coach note is never replayed. At most the newest 10 pending session notes are sent, each cut to 500 characters. Model-written text is stripped of tags, markdown links, `scheme:` links, web addresses and control characters and length-capped; a brief or note empty after that is rejected and retried.
- **Versioning:** a change to the system prompt or tool contract bumps `PROMPT_VERSION` in `coach/config.ts`, recorded in every result.
- **A requested block** (below, "Asking for a new block") adds one line to `facts`: "The athlete asked to replace their current block before it ended (the current block felt too hard)." (`requestLine`, `coach/history/request.ts`; `other` and no reason say "no reason given"). The system prompt and the tool are unchanged, so `PROMPT_VERSION` is too. The fallback planner ignores the request.
- **Not yet in the app:** a preview of a block before it is saved.

### Other providers

The call sits behind `ModelClient` (`coach/model/llm.ts`). `COACH_PROVIDER` picks the implementation (`coach/model/provider.ts`).

| `COACH_PROVIDER` | Needs | Notes |
|---|---|---|
| `anthropic` (default) | `COACH_API_KEY`; `COACH_MODEL` optional | The prompt, effort and eval baseline were built and measured on Claude |
| `openai-compatible` | `COACH_API_KEY`, `COACH_BASE_URL` (the root before `/chat/completions`), `COACH_MODEL` (no default) | Any server with OpenAI chat-completions and function calling that accepts a named `tool_choice` (the request forces the one function). One `fetch`, no SDK |

The key is `COACH_API_KEY` for every provider. In GitHub Actions set the secret `COACH_API_KEY` and, for another provider, the repository variables `COACH_PROVIDER`, `COACH_BASE_URL`, `COACH_MODEL`. `npm run doctor` checks the set.

The pools, validators, retry loop and fallback do not change. A model that names an exercise outside the list, sends non-JSON arguments or skips the call is rejected and retried like any bad answer. Plan quality does change: the prompt was tuned on Claude, so compare a few `coach:generate` dry runs by eye before trusting another model. A model with no entry in `coach/model/prices.ts` shows cost "unknown". A server that returns no `usage` shows zero tokens and $0.

**Privacy.** With another provider, invited people send their training answers and notes to that provider, not to Anthropic. The privacy notice names the company in `operator.model.company` of `instance/spotter.config.json` (Anthropic by default). Before you switch, set it and `operator.model.product` to your provider ([instance/README.md](../instance/README.md)): once that build is deployed, people accept the notice again on their next visit. No tracked file changes. `npm run doctor` fails when `COACH_PROVIDER` is not `anthropic` and the notice still names Anthropic; it sees only variables set where it runs, not a repository variable.

## Saving a block

```bash
npm run coach:run -- (--all-expired | --user <person>) [--fallback-only] [--model <id>] [--dry-run]
```

A flag value that starts with `--` is an error, so `--model --dry-run` cannot turn a preview into a save. The CLI is `coach/cli/run.ts`, the loop `coach/run/batch.ts`. Per person it runs `buildForUser` (the code `coach:generate` shares), `planToSchedule`, `saveBlock`.

- It prints one JSON object with `saved`, `skipped` and `failed` people (progress on stderr). It exits 1 only when someone failed; one failure never stops the others.
- Everything it prints or writes may be public (the Actions log, the job summary, the alert issue), so a person is their 8-hex short id and nothing else: `warnings` are rule names, `unreachable` and `unresolved` are counts, and a model error is `model API returned <status> (<code>)` with no text from the response body, or `no response (<name> <code>)` when no HTTP answer came (such as `no response (TypeError ECONNREFUSED)`). A failure reason is one of: `database error <SQLSTATE> (<class>)`; `system error <code>` (or `system error` when the code is not a plain token); `no valid plan (<rules>)`; one of the run's own messages, which name the person by short id (`RunError` in `coach/types.ts`); or `unexpected error (<type>)` for anything else. On your own terminal (neither `CI` nor `GITHUB_ACTIONS` set) a failure also prints its full message after `in full:`, and a fallback after a model error prints the provider's own message or the full error (`the model call failed, in full: ...`).
- `--dry-run` runs everything except the save. `--user` (an id, an id prefix of 8+ hex characters, or an email) builds for that person, due or not.
- Before the block step every run enriches live schedules that lack slots (below), so a live `Workout N` without a block row is recorded as `legacy` block N before the person's next block is numbered. The summary lists `enriched` and `enrichSkipped`; each skipped one is an alert reason (`not_enriched`). `--enrich-only [--user <person>] [--dry-run]` runs only that step, needs no key and exits 1 when any schedule was refused or failed.

Rules:

- **Who is due** (`history/due.ts`): not removed, bound, onboarded, and `schedules.to_date` missing or at most tomorrow, or an open request for a new block (`preferences.block_request_at`) whatever the end date. "Tomorrow" is the person's own, from `preferences.timezone` (UTC while unset or unknown).
- **Dates:** the swap is immediate. `from_date` is today in the person's zone (`todayIn`, `coach/dates.ts`). A person whose block ends tomorrow loses its last day or two, and the title (the localStorage key and `sessions.workout`) changes at once.
- **The save** (`saveBlock`) is one transaction: archive the active block; insert `blocks` and one `block_exercises` row per slot; upsert `schedules` and insert a `schedule_history` row; set `consumed_at` on the session notes the model was shown (none when no model chose the plan; a note written meanwhile stays pending); reset `preferences.resubmit_count`; fulfil the request for a new block the run read before planning, if it is still the open one (its time and reason move from `preferences` to the new `blocks` row as `requested_at` and `request_reason`, whatever made the person due; a newer request stays open). Any failure rolls everything back. A second save of the same number fails on `UNIQUE (user_id, number)` and the person is `skipped`.
- **A new block is live at once.** The previous one stays in `schedule_history` and as an archived `blocks` row. On a model failure the fallback is saved with `fallbackReason` and `fallbackCause` (`unavailable`, `rejected`, `quality`). When the run's time budget runs out during the model calls (`budget`), nothing is saved and the person is `deferred` (see "Time budget"). **Exception:** in an `--all-expired` or `--new-only` run, when the model was unreachable or answered an HTTP error (`unavailable`) and the live block has not ended, nothing is saved; the person is `skipped` and tried again the next day. `--user` and `--fallback-only` always save. A hard violation (`NoValidPlanError`) saves nothing and the person is `failed`.
- **Numbering:** the block number is one more than the higher of the highest `blocks.number` and the live schedule's `Workout N` (1 when there is neither), so a dry run and `coach:generate` give the same number as the real run. Only the number: for a person whose live `Workout N` has no block row yet, the real run first records block N (enrichment), so its phase and rotation can differ from the preview's, which does not. The title is `Workout N`. A second save of the same number fails on `UNIQUE (user_id, number)`.

## Asking for a new block

On Plan, "Ask for a new block" opens a sheet with an optional reason (Too hard, Too easy, Wrong equipment, Something else) and the requests left. The app has no server and never runs the coach, so the request is a mark that the next scheduled run fulfils: the daily `--all-expired` run, or the half-hourly `--new-only` run when `COACH_FIRST_BLOCK_RUN=true` (it takes requests made within its 3-hour window; an older one is the daily run's). The sheet says "Requested. Your new block usually arrives within a day." and shows that until the block arrives.

- **Where it lives:** the open request is `preferences.block_request_at` and `block_request_reason` (one per person). The save that fulfils it moves both onto the new `blocks` row (`requested_at`, `request_reason`) in its transaction. Migration `022`.
- **Functions:** `request_new_block(reason)` and `block_request_status()`, `SECURITY DEFINER`, for `auth.uid()` only ([rls.md](rls.md)).
- **Budget:** one open request at a time (`already_requested`), and at most 2 blocks that fulfilled a request in the last 30 days, counted by `blocks.created_at` (`limit_reached`). The number lives in one place, the internal SQL function `block_request_limit()`; the status returns it as `limit` and the app words the budget and the refusal from it. A person with no block yet gets `no_block`.
- **The reason list** (`too_hard`, `too_easy`, `wrong_equipment`, `other`) is `REQUEST_REASONS` in `coach/history/request.ts` and the CHECK constraints of `022`; `coach/history/request.test.ts` keeps them equal. A code the coach does not know is read as no reason, with a warning.
- **Saving** records and clears only the request the run read before planning (`saveBlock`'s `requestAt`): a request made while the block was being built stays open for the next run.
- **The reason** is a code, never free text: free text would be new personal data sent to the model. It reaches the model as one line of `facts` (above).
- **Dates:** the new block starts on the day it is saved, like any block, and replaces the current one at once. The current block is archived as it is; its planned `to_date` stays on its `blocks` row, and the saved schedule is never edited.
- **Model down:** as for a due person, an `--all-expired` or `--new-only` run that cannot reach the model saves nothing while the current block has days left; the request stays open and the next run tries again.

### What the coach used

Every block saved since migration `022` stores `inputs` in `schedules.content` (`CoachInputs`, `coach/run/schedule.ts`): the profile answers it was planned for (experience, goal, days, workout length, the number of equipment items), the adherence and average effort of the facts (rounded), whether the model or the deterministic planner chose the exercises, and the request reason when the person asked for it. No free text and no injuries: the app already holds the profile, and the summary only says what was used. Plan shows it as "What the coach used for this block" (a sheet in the lazy `BlockRequestSheet` chunk). An optional field, so `SCHEDULE_VERSION` does not change; older blocks show no button.

## Block memory

| Table | Holds |
|---|---|
| `blocks` | One row per block: `number`, `phase`, dates, `status` (active or archived), `source` (`coach` or `legacy`), model and prompt metadata. Unique on `(user_id, number)` |
| `block_exercises` | One row per slot, keyed by bank id, with day and slot index, role, pattern, sets, rep range, rest |
| `session_notes` | Free-text feedback for the next block; the generator reads rows where `consumed_at IS NULL` |

`history/ledger.ts` reads the last `HISTORY_BLOCKS` blocks: blocks used, current streak, last slot. Anchors come only from `coach` blocks.

## Exercise choices

A person rates an exercise, leaves it out for good (Never again) or swaps it for the rest of the block ([ux/exercise-options.md](ux/exercise-options.md)). Tables and functions: [rls.md](rls.md). The coach reads them through `history/choices.ts`.

- **Exclusions** (`exercise_exclusions`, reason `asked` or `hurts`): unioned into `dropCandidates` in `run/run.ts`, so code removes them from every pool before the model or fallback chooses, including anchors, repair, rebalance and swap options. A slot whose pool is all excluded relaxes like an empty pool.
- **Swap options** (`select/swapOptions.ts`): every schedule exercise stores up to `MAX_SWAP_OPTIONS` alternatives with the slot's `day_index`, `slot_index` and set count. Order: the slot's own pattern, then the pattern's other roles, then other patterns sharing the exercise's first primary muscle. One place is kept for the best same-muscle option when one exists. Every option fits the equipment, avoided equipment, injuries and `dropCandidates`, is not already on that day and logs like the slot exercise (`loggingKind`). Rotation rules do not apply: a swap is the person's own choice. Each option is sized by its own role and records why it is offered (`match`: `movement` or `muscle`). Every schedule exercise carries `day_index` and `slot_index`, equal to its `block_exercises` row; the database, app and coach address a slot only by them.
- **Enriching a live schedule** (`run/enrich.ts`): a schedule saved before slots lacks `block_id`, `day_index`/`slot_index`, `swapOptions` and, for a legacy one, `id`. `enrichSchedule` adds exactly those. `enrichForUser` uses only the `blocks` row whose `number` is the title's: if it exists, its `block_exercises` must equal the content's slots, else nothing is written and the person is `refused`. If none exists it inserts a `legacy` one in the same transaction as a compare-and-set `UPDATE schedules` (a schedule replaced meanwhile is left alone); the next block is numbered after it. A schedule with indexes on only some exercises is refused. It never points a schedule at another block.
- **Swaps** (`schedule_swaps`, append-only; a swap is ended, never deleted): the saved schedule is never edited. The app applies open swaps on read (`frontend/src/utils/applySwaps.ts`). `facts.ts` compares each session with the exercise planned at its `logged_at`, so a swapped slot gives no skip signal for either exercise. The ledger counts every exercise planned in the block; anchors use the plan at the block's end. `coach/integration/swap-slots.test.ts` checks the app and the coach loader agree.
- **Feedback** (`exercise_feedback`, append-only): ratings with a note or the *hurts* reason written after the newest block reach the prompt as an escaped `<exercise_feedback>` block, capped by `MAX_FEEDBACK_NOTES` and `MAX_FEEDBACK_NOTE_CHARS`. *Hurts* also inserts an exclusion.
- **Preferences:** the newest rating of each exercise from any block: Good (1), OK (0) or Not for me (-1). OK and unrated are neutral. A Not for me whose only reason is *too easy* counts as neutral, since it asks for progression.
  - `dislikedPicks` (`select/preferences.ts`) names a slot holding a disliked exercise while a liked or neutral candidate of that slot is free. The fallback avoids it and `repairDisliked` moves it to the first fitting alternative that adds no violation. `generateBlock` runs the same repair on an accepted model plan, sizes sets again, validates again, keeps the result only if it still passes and records a `disliked_repaired` warning per moved slot. A disliked exercise is still chosen when nothing else fits. The model's briefs are kept as written, so a brief may still name the moved exercise.
  - A disliked main lift the newest block anchored is released (`releasedAnchors`). It takes no place in `MAX_FORCED_ROTATIONS`.
  - Each slot lists `liked` and `disliked` ids among its candidates for the model. How it weighs them is in `prompts/system.md` ("Choosing").
  - `ratingsUsed` (`select/ratingsUsed.ts`) compares the final plan with the newest coach block. When a rating swapped something out or brought something in, `adaptReasons` adds a "Used your ratings" line (`ratings_used`).

### Stalls and set data

`history/sets.ts` finds stalled exercises from `session_sets`: build-week sessions of the last 8 weeks only (deload weeks come from `week_plan`/`deload_weeks`, else the last 7 days of the block; a session that fits no block is ignored), at least four, and the best set of each of the last two no better than every one before. A stall never evicts an anchored main lift. The same file gives the prompt a `last_time` summary per candidate.

## What the coach learns from

Every signal is read from the database at each block; there is no hidden state. The right column is the test that fails if the signal stops changing the next block.

| What the person does | What changes | Test |
|---|---|---|
| Rates an exercise | Ranking, released anchors, the "Used your ratings" line | `coach/integration/ratings.test.ts` |
| Never again | Removed from every pool | `coach/integration/feedback-loop.test.ts` |
| Rates a workout hard twice in a row | Early deload | `coach/integration/feedback-loop.test.ts`, `coach/plan/adapt.test.ts` |
| Misses workouts, returns after a gap | Bonus day dropped, a lighter returning block | `coach/plan/adapt.test.ts`, `coach/history/facts.test.ts` |
| Skips an exercise often | Dropped from the pools | `coach/plan/adapt.test.ts`, `coach/history/facts.test.ts` |
| Stops progressing on a lift | Rotated out unless an anchored main | `coach/history/sets.test.ts` |
| Logs sets | "Last time" lines in the prompt and the app | `coach/history/sets.test.ts` |
| Swaps an exercise | Counted as the replacement, never as a skip | `coach/history/facts.test.ts` |

Whether the changed blocks make people stronger is not measured ([coach-quality.md](coach-quality.md)).

## Plan quality and the eval

Tool: `coach/evals/` (profiles, validators held to the windows in `standards.ts`, a runner that writes `coach/evals/report.md`). Results and method: [coach-quality.md](coach-quality.md).

```bash
SPOTTER_NO_DOTENV=1 npm run coach:eval                              # offline: no key, no database; rewrites report.md
SPOTTER_NO_DOTENV=1 npm run coach:eval -- --case <name> --print     # one profile on screen
SPOTTER_NO_DOTENV=1 npm run coach:eval -- --record-simulated        # rewrite coach/evals/recorded/simulated/
COACH_API_KEY=... npm run coach:eval -- --judge                    # prints the cost estimate and stops
COACH_API_KEY=... npm run coach:eval -- --judge --yes-spend --max-usd 2   # spends: scores each plan with coach/evals/rubric.md
```

The judge is opt-in three times over (`--judge`, `--yes-spend`, a key set in the shell; no env file is ever read) and never runs in CI or a test. It prints an estimate first and refuses when the worst case is above `--max-usd` (default 2; a generation counts at all its attempts). It asks for one attempt when the budget left is below a worst-case call, stops mid-run if the real spend passes the cap, records a failing profile with no score and always prints the comparison and real cost.

`--prompt-a` and `--prompt-b` take `before` (the `coach-2.0.2` prompt in `coach/fixtures/legacy/prompt-2.0.2/`), `current`, or a system prompt file path. Each profile gets a block from each prompt, then both are judged.

The judge and the generation use the coach's provider. With an OpenAI-compatible provider pass `--model` and `--judge-model` (or `COACH_MODEL`), or the run stops before any spend. A model with no price in `coach/model/prices.ts` also stops it, unless `COACH_PRICE_INPUT_PER_MTOK` and `COACH_PRICE_OUTPUT_PER_MTOK` (both set, positive, US dollars per million tokens) give one. They apply only to an unlisted model.

## Block automation

GitHub Actions runs `.github/workflows/generate-workout.yml` daily at 08:00 UTC: Node 22, `npm ci`, `npm run coach:run -- --all-expired`. Most days nothing is due; a second run the same day changes nothing.

**First block (optional, off by default).** Without it a new person's first block comes from the next daily run, so they wait up to a day. With the repository variable `COACH_FIRST_BLOCK_RUN=true` (and `ENABLE_SCHEDULED=true`), the same workflow also runs every 30 minutes (minutes 10 and 40, except 07:00 to 08:59 UTC, when the daily run serves new people) with `npm run coach:run -- --new-only`, so the first block usually arrives within an hour of onboarding. Its cost: each run bills about one Actions minute even with nobody new (checkout, `npm ci` from the npm cache, one query), about 1,320 minutes a month. Turn it on for a public repository (Actions minutes are free there) or when your plan's allowance is paid for or mostly unused; on a private repository on GitHub Free it would take most of the 2,000 monthly minutes, and running out stops every workflow, the backup included. While the variable is not `true`, the job `if` skips the frequent run and a skipped job bills nothing. The waiting screen says "usually arrives within a day", true either way. The app has no server to start a run: dispatching the workflow from the browser would need a GitHub token there, and a Supabase Edge Function would add a runtime the template does not have. `--new-only` selects with one query (`newUsers`, `coach/history/due.ts`) the people who are enrolled, not removed, onboarded, and either have no schedule row and saved their profile within the last `NEW_PROFILE_WINDOW_HOURS` (3), or asked for a new block within that window (above, "Asking for a new block"). With nobody, it exits after that query. It shares the batch path with `--all-expired`: `COACH_FALLBACK_ONLY`, `COACH_MAX_USERS_PER_RUN`, the time budget and the summary apply. It skips the enrichment, the "onboarded with no schedule" and time-zone checks, and its deferrals never alert; its alert only comments on an open `coach-run` issue, like a manual run, and never opens, edits or closes one. A person it could not serve within the window is left to the daily run, which retries and alerts: a failure that repeats would otherwise cost model calls every half hour. To halve the cost, change the second cron of `generate-workout.yml` to one minute an hour, and the job's `if` and `NEW_ONLY` expression to match (`scripts/workflows.test.ts` checks they agree).

- Secrets: `COACH_API_KEY`, `DATABASE_URL` (the transaction pooler). With the repository variable `COACH_FALLBACK_ONLY=true`, every run is `--fallback-only` and needs no key; the job summary opens with a warning saying so ([self-hosting.md](self-hosting.md#no-model-key)). Any value but `true` or `false` stops the run.
- One run at a time (a `concurrency` group), so a manual dispatch or a new-only run never pays for the model twice. GitHub keeps one waiting run per group and cancels an older waiting one; the new-only schedule leaves out the hours around the daily run so it does not replace a daily run waiting behind it.
- The generator step has a 30-minute timeout (the job 45, so the summary and issue steps still run), `contents: read` and `issues: write`, and commits nothing.
- Manual run: Actions, Generate Training Blocks, Run workflow. `dry_run` saves nothing. `user` builds for one person, due or not. `enrich_only` runs only the enrichment (with `dry_run` it writes nothing; such a run never edits or closes the `coach-run` issue).

**Schema guard.** Before anyone is selected, `coach:run` checks with one query that `_migrations` records `REQUIRED_MIGRATION` (`coach/run/schema.ts`, today `022_block_requests.sql`, the newest template migration the coach reads or writes) and otherwise stops with "migration 022_block_requests.sql is not applied: run npm run migrate" (exit 1, an alert). Raise the constant when the coach starts to need a newer migration.

**Cost guard.** `coach:run --all-expired` (and `--new-only`) refuses to start (exit 1, nothing built) when more people are due than `COACH_MAX_USERS_PER_RUN`; the message says how many of them asked for a new block. Each saved block logs input and output tokens and an estimated cost; the summary carries them per person and for the run. An unknown model prints no cost rather than zero. Set a spend limit on the API key at your provider ([runbooks/security.md](runbooks/security.md)).

**Time budget.** A run has `COACH_TIME_BUDGET_MINUTES` of wall clock (10 to 28, default 25), counted from the start of the process; a bad value stops the run. The guarantee is the per-call cut: every model call's timeout is cut to what is left of the budget, and no attempt, call or overload wait starts once it is spent. A person whose budget runs out during their model calls gets no fallback (`fallbackCause: 'budget'`): nothing is saved and they are `deferred`. On top of that, a heuristic for "worth starting": before each person, `runBatch` starts them only while one full call plus the database work is left (`PERSON_RESERVE_MS`: `REQUEST_TIMEOUT_MS` plus a minute, 3 minutes). When it is not, nobody else is started. Deferred people are listed in the summary ("Deferred to the next run (time budget)" on the job page) and keep their block. Due people are visited longest waiting first (no schedule or no end date, then the oldest day they started waiting: the `to_date`, or the day of their request for a new block when earlier; `dueUsers`), so the next daily run reaches them first. The cap of 28 keeps the run below the workflow step's `timeout-minutes: 30` (`scripts/workflows.test.ts` checks it): a step killed by GitHub writes no summary and no alert. For a longer budget, raise the step's `timeout-minutes` in `generate-workout.yml` and `MAX_TIME_BUDGET_MINUTES` in `coach/config.ts` together. A deferred backlog counts toward `COACH_MAX_USERS_PER_RUN`: if the run refuses to start after days of deferrals, run `coach:run -- --user <id>` for the oldest people, or raise the cap for one run. A first deferral does not alert. There is no state kept between runs, so the person's own end date stands in for "deferred last time too": a deferred person whose block ends today or earlier (or who has none) was already due on the previous daily run, and that alerts. A person due only because they asked for a new block keeps their current block meanwhile: their deferral says so and alerts only once the request is more than 2 days old (`REQUEST_URGENT_AFTER_DAYS`, `coach/run/batch.ts`).

**Alerts.** `--summary-file <path>` and `--alert-file <path>` write a markdown summary and a JSON payload `{ alert, title, reasons, body, counts, dryRun }` (`coach/run/alerts.ts`). `alert` is true when anyone failed, was skipped, was deferred with a block that ends today or earlier, got a model-run fallback or is onboarded with no schedule after the run, or when the run died before a summary. A `--fallback-only` run asked for its fallback, so that is not an alert. The workflow's last step (`scripts/ci/coach-alert.ts`) opens or updates one issue labelled `coach-run`, stamping the time of the alert in the body (`<!-- last-alert:<ISO> -->`), and closes it on a full, real, clean run once that last alert is more than 3 days old (an issue opened before the stamp counts from its creation). The stamp, not the issue's `updatedAt`, because a comment of yours bumps `updatedAt` and would keep the issue open. When the issue cannot be written, the alert's title and body go to the job summary and a warning annotation under "Alert not filed: Issues unavailable" (Issues switched off, which `npm run doctor` warns about) or "Alert not filed: GitHub refused (<message>)" (any other refusal), and the step fails so the run is red; with no alert, that is a warning only. When the script cannot run at all (a failed checkout or Node setup, a crash before it writes its done-file), the step's shell opens the issue, or comments on the open one, with `gh` alone, giving the run link and the generator's outcome, and fails the step (`scripts/workflows.test.ts` runs that fallback). The body is cleaned first (no backticks, `@`, links, emails, tags or newlines) and names people by 8-hex short id only. What each line means: [runbooks/model-down.md](runbooks/model-down.md).

**Plan overdue (the dead-man signal).** When the run itself stops (scheduled workflows off, a missing secret, failures nobody reads), no issue opens. The app covers that: from 2 days after a block's `to_date` (`OVERDUE_AFTER_DAYS` in `frontend/src/stats/planOverdue.ts`, at least two missed runs) Today shows "Your next block is late" with an "Email support" link and Plan points to it, so a silent coach failure surfaces through the people it affects.

## Time zones

A person's IANA zone is `preferences.timezone` (set by `set_timezone()`; unset means UTC).

- **App:** `set_timezone(tz)` runs the first time the app opens with a profile and whenever the phone's zone differs from the last accepted one, so even the first block is dated in the person's zone. It accepts only `UTC` and Area/City names in `pg_timezone_names`. The device remembers the accepted zone in `spotter_timezone:<userId>` and a refused name in `spotter_timezone:<userId>:refused`; `clearUserData` removes both. The app buckets days with `localDay` (`frontend/src/stats/localDay.ts`) using the zone it was told, so History, the heatmap and the streak agree.
- **Coach:** `buildForUser` reads the zone and computes everything by `todayIn(tz, now)`: who is due, `from_date`, `to_date` and the "model unavailable but the block has days left" skip. `now` is injectable in `runBatch`. The alert issue lists anyone whose stored zone this runtime does not know.

For a zone far ahead of 08:00 UTC, a block that ended yesterday there is built the next morning there at the latest, and a block never starts on a day that has not begun for the person. Midnight and daylight-saving tests: `coach/dates.test.ts`, `coach/history/due.test.ts`, `frontend/src/stats/localDay.test.ts`.

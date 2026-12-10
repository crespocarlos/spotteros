# Coach, training profile and reference data

The monthly block generator and the data it reads. `AGENTS.md` has the working summary.

## Training profile (`preferences` table)

- The profile lives in typed columns: `experience`, `goal`, `days_min`, `days_max`, `session_minutes`, `equipment_json`, `avoid_equipment_json`, `injuries_json`, notes, `equipment_catalog_size`. `preferences_json` is kept for rollback and no longer written or read.
- The rules are in SQL only: `validate_profile()` and `save_profile()` in `db/migrations/003_profile.sql`. The frontend calls `save_profile(mode, profile)` through `data.ts`, modes `submit`, `update`, `resubmit`. It answers `{ ok: true }` or `{ ok: false, error, fields? }` (`invalid_profile`, `not_enrolled`, `removed`, `not_found`, `invalid_mode`). Any valid save marks the user onboarded (`onboarding_complete = 1`). `db/tests/profile.test.ts` checks it against `db/tests/fixtures/profile-cases.json`.
- The only JavaScript left is `lib/profile/row.ts` (`rowToProfile`, `COLUMN_NAMES`, `EQUIPMENT_KEYS`, `INJURY_TAGS`). The generator (`coach/run/run.ts`, run by `npm run coach:run`) reads the columns through `rowToProfile`.
- `equipment_catalog_size` is the item count of `data/equipment.json` when the profile was saved. When the catalog grows, `enrollment()` returns `equipmentOutdated: true` (and `incompletePreferences: true`) until the user saves the form again. It returns `profileIncomplete: true` when an essential field is missing, so the banner can tell "complete your profile", "review new equipment" and both apart. New equipment items need a migration for `equipment_catalog`: `node db/gen-equipment-migration.ts --next`.
- `data/equipment.json` is the single equipment list. `lib/profile/equipment.test.ts` fails when `frontend/src/constants/equipment.ts` differs, so edit both together.

## Reference data: exercise bank

`data/exercises.json` is the curated exercise bank (about 210 entries), reference data and not per-user data. The coach reads it to filter and choose exercises. It ignores the `guidance` of each entry: guidance reaches the app through the `exercise_guidance` table ([guidance.md](guidance.md)), never through the schedule or the model prompt. A schedule exercise carries only its bank `id`, which the app uses to look the guidance up.

- Vocabulary (patterns, muscles, roles, injury tags) and the semantic rules: `scripts/exercises/vocab.ts`. Validator: `scripts/exercises/validate.ts`.
- Validate with `npm run validate:exercises`. Run the validator and coverage tests with `npm run test:scripts`.
- `id` values are immutable once published. A historical or alternative name goes in `aliases`, never in a second entry.
- `equipment` means ALL listed keys are required; alternatives are separate entries. Keys come from `data/equipment.json`. Cardio keys and `no_equipment` are never requirements. A bodyweight exercise uses `[]` or `["floor_mat"]`.
- `video_id` stays `null` until a person has checked an id. Verified videos live in `guidance.videos` ([guidance.md](guidance.md)).
- `scripts/exercises/legacy-names.json` is a frozen list of the names used in earlier generated blocks. `npm run gen:exercise-ids` fails when a name matches no bank entry or a label is shared by two entries; its test checks that every name resolves.

Tag definitions (one meaning each; `CONTRA_RULES` in `scripts/exercises/vocab.ts` enforces the mechanical ones):

| Tag | Meaning |
|---|---|
| `lumbar-load` | External load carried through a squat or hinge (barbell, trap bar, dumbbell, kettlebell or cable hinge; any barbell or rack squat), plus straight-leg raises and sit-ups. Supported hip thrusts and glute bridges are not tagged |
| `shoulder-extension-loaded` | Barbell or Smith presses lowered to the chest, dips, and flyes with a deep stretch |
| `overhead` | Arms loaded above the head: every vertical pull, front or overhead raises and extensions |
| `unilateral` | One side at a time, or alternating sides |

## Schedule format

Schedules are JSON text in `schedules.content`. The `Schedule`, `Day` and `Exercise` interfaces in `frontend/src/types.ts` are the canonical shape.

`planToSchedule` (`coach/run/schedule.ts`) builds the JSON from a plan:

- Block: `title` `Workout N`, `from_date`, `to_date` (27 days later), `days[]`, optional `coach_note`.
- Day: `title`, `coach_brief`, `exercises[]`.
- Exercise: `name`, `prescription` (such as `4 / 6 to 8`), `rest` (such as `90s`), `machine` (from the equipment labels), `cues`, `youtube_url` (only for a checked `video_id`).

Since migration `005` it also carries what the app needs to log sets and explain the block:

- Per exercise: `id` (the bank id; a set is keyed by it), numeric `sets`, `rep_min`, `rep_max`, `rest_s`, `muscle_groups` (the bank's primary muscles).
- Per day: `estimated_minutes` (`coach/plan/time.ts`).
- Per block: `adaptations` (`{ code, text }[]`, plain-language reasons from `adaptReasons` in `coach/plan/adapt.ts`; absent when nothing changed) and `block_id` (the `blocks.id`, added by `saveBlock` once the row exists).
- Later fields: per block `deload_weeks` and `week_plan` (`{ week, kind, sets_multiplier, load_multiplier }[]`, what each week asks against week 1; the app does not apply it yet). For a hold, `rep_min` and `rep_max` are seconds and the prescription ends in `seconds` (`3 / 20 to 40 seconds`).

Every old field stays. The app checks the shape at runtime (`frontend/src/utils/scheduleGuard.ts`, valibot). The new fields are optional so an older block passes; a garbage value gives the `invalid_schedule` failure and the schedule error screen.

A block saved before `005` has no `id`. The app resolves the name through `frontend/src/generated/exercise-ids.json` (every bank name, alias and legacy name to the bank id). `npm run gen:exercise-ids` writes it; a test and `--check` in `test:node` keep it equal to the bank. Run it after editing `data/exercises.json`.

Legacy Markdown history is not kept in the repo. `npm run backfill:blocks -- --user <id> --dir <folder>` reads `current_schedule.md` and `past_workouts.md` from any folder once. The owner's originals are in the private downstream under the tag `archive/data-users-final`; the fixtures under `coach/fixtures/legacy/` are synthetic.

```ts
interface Exercise {
  name: string;
  prescription: string;  // e.g. "3 / 10"
  rest: string;
  machine?: string;
  cues?: string;
  youtube_url?: string;
}

interface Day {
  title: string;
  coach_brief?: string;
  exercises: Exercise[];
}

interface Schedule {
  title: string;
  from_date: string;   // YYYY-MM-DD
  to_date: string;     // YYYY-MM-DD
  days: Day[];
}
```

## Coach (training planner)

`coach/` is grouped by job:

| Folder | Holds |
|---|---|
| `plan/` | skeleton, split, volume, time, phase, adapt |
| `select/` | candidates, repair, fallback, rebalance, validate-plan |
| `history/` | ledger, facts, sets, legacy, due |
| `model/` | llm, prompt, schema, generate, `prompts/` |
| `run/` | run, batch, persist, schedule |
| `integration/` | cross-module tests |
| `cli/` | the commands |

`bank.ts`, `dates.ts`, `config.ts`, `types.ts`, `fixtures.ts`, `test-db.ts` and `test-seed.ts` stay at the top. Every test sits beside its module.

Given a profile, the deterministic part builds a **block skeleton**: days, pattern slots, sets, rep ranges, rest, a week plan with a deload (a block is 4 weeks by default, `COACH_BLOCK_WEEKS`), estimated minutes, weekly volume per muscle. Choosing exercises, the ledger, the Claude step and saving the block follow below. **The only runtime user is `npm run coach:run` (the monthly GitHub Action). No Netlify function runs it.**

- TypeScript with no build step. Node **22.18 or newer** strips the types: the root `package.json` is `"type": "module"`, imports use `.ts` extensions, only erasable syntax (no `enum` or parameter properties), type-only imports need `import type`.
- `npm run test:coach` runs `node --test "coach/**/*.test.ts"`. `npm run typecheck` (includes `coach/tsconfig.json`) runs `tsc` with the flags of `tsconfig.base.json`: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`, `verbatimModuleSyntax`.
- `coach/config.ts` is the single source for every number below. Change a rule there, not in the modules.
- `coach/` imports only Node built-ins, `pg` (through `lib/db/client.ts`, in the CLIs), `@anthropic-ai/sdk`, `data/exercises.json` and `scripts/exercises/*.ts`. Library code takes a `Db` (`query`, `tx`, typed in `coach/types.ts`) and never opens a connection. The `coach:generate` and `coach:run` CLIs also read the profile through `lib/profile/row.ts` (`rowToProfile`), and one test reads its injury tags to keep the injury table in step. `coach/test-db.ts` builds a PGlite database (`makeDb({ serve: true })` also exposes it for the CLI tests). Later specs extend the import list explicitly.

### Planning rules

| Rule | Value |
|---|---|
| Splits | 1 day Full Body A; 2 A, B (chest on both days); 3 A, B, C; 4 Upper A, Lower A, Upper B, Lower B; 5 Upper A, Lower A, Push A, Pull A, Legs; 6 Push, Pull, Legs twice. Core days are the minimum asked for (clamped to 6), never more. A range such as 3 to 4 or 5 to 7 adds one optional bonus day only while the week stays at 6 training days (7 only for someone who asked for 7 as a minimum) |
| Day shape | At most one `main` and one `secondary` lift, then accessory and isolation slots, always ending with exactly two `core` slots. Roles never go back (main, secondary, accessory, isolation, core). No single-joint pattern (`ISOLATION_PATTERNS`) comes before a multi-joint one |
| Phases | `volume`, `intensity`, `variation`, then repeat; `main` anchors except in `variation` |
| Rep ranges | By goal (`GOAL_REPS`): powerbuilding main 6-8 (intensity 3-6), secondary 8-10 (6-8), accessory 10-15 (8-12), isolation 12-20 (10-15), core 10-15 (8-12); strength main 4-6 (2-5); hypertrophy main 6-10 (5-8); fat loss and general fitness main 8-12 (6-10); maintenance main 5-8 (4-6). A hold (plank) is 20 to 40 seconds (30 to 45 in intensity), written by `planToSchedule` |
| Rest (s) | By goal (`GOAL_REST`): powerbuilding, hypertrophy and maintenance main 150 (intensity 180), secondary 105 (120), accessory 75, isolation 50, core 40; strength main 180 (240); fat loss and general fitness main 90 (120), accessory 60, isolation 45, core 30. Strength and powerbuilding sessions of 45 minutes or less cap them (`SHORT_SESSION_REST_CAP`: strength main 150, secondary 105; powerbuilding main 120, secondary 90; accessory 60, isolation 45, core 30) so the protected lifts fit |
| Block | `COACH_BLOCK_WEEKS` weeks, 2 to 8 (default 4; days = weeks x 7; unset or empty is the default, anything else stops a run that builds a block). The last week is the deload, the others build (sets x0.6 rounded up, min 1; load x0.9). The schedule says so in `week_plan` |
| Time | Per slot `(sets x (work + rest) + 60) / 60`, work 40 s (main, secondary, accessory) or 30 s (isolation, core). Budget `session_minutes - 5`. Trim isolation sets, then accessory sets (both never below 2), then drop isolation slots, then accessory slots. Protected slots (main, secondary, core) are never trimmed, so a 30-minute session stays over budget and `buildSkeleton` reports a `time_trim` warning per day (the block then says so: `shorter_sessions_limit`) |
| Weekly volume | Hard sets per muscle: primary 1, secondary 0.5 (muscles per pattern come from the bank). Bands in `BASE_BANDS`: beginner x0.6, advanced x1.2, maintenance x0.7, Abs and Calves unscaled. Checked on the core days, build weeks. See "Volume balancing" below |
| Progression | Not computed by the coach. The app starts each set from the last logged one, and the prompt tells the model to use the `last_time` line (add a rep below the top of the range, then the smallest load step). The deload week is data only (`week_plan`, and one line in the block's adaptations) |
| Beginner or returning | Main lifts come from stable bilateral patterns (squat, hinge, horizontal press, row, pulldown; `isStableMain`): no dips, pull-ups, overhead presses, one-sided lifts or hip thrusts unless nothing else fits. A day whose main would be an overhead press trades patterns with its secondary lift. Returning means adherence under 0.7 and the last workout 14 or more days ago: the block is built at about 0.7 of the sets (bands scaled with them), without a bonus day, and says so (`returning_lighter`) |

**Volume balancing.** The skeleton sizes sets from the average muscles of each pattern. After the exercises are chosen, `rebalance` (`select/rebalance.ts`) moves sets, and with no model also exercises, until the real volume is in its bands, each major muscle is on two days and pull is at least 0.8 of push. Limits:

- No exercise gets more than 4 sets from a move (3 for an isolation exercise in a day with a main lift).
- Sets spread across a group's slots before one is stacked.
- Strength and powerbuilding never top up chest or shoulders with flyes or lateral raises while a press is in the week.
- A move never pushes a day further over its time budget (accepted when the day ends within budget or does not get longer).
- The groups of an injured region are never raised above their band minimum (`INJURY_GROUPS`).

`adapt(facts)` turns adherence, effort, session length, skip rates, stalls and a long gap into adjustments. `extraAccessorySets` is withheld when an early deload or a shorter session is also requested; `recentEfforts` is oldest first. `buildSkeleton` accepts them as `adjustments` (extra sets are added after volume balancing and before trimming; the bonus day is chosen from the trimmed volume). It throws on a non-integer or inconsistent day range or a non-finite `session_minutes`.

### Bands and thresholds

They live in `data/coach-bands.json`:

- the weekly hard-set range per muscle group (intermediate base, scaled by experience and goal) and which muscles make up each group;
- the adherence floor (0.7);
- the effort thresholds (4.3 high, 2.5 low, the last 4 ratings);
- the skip rule (rate above 0.3, at least 4 logged workouts that planned the exercise).

`coach/config.ts` reads the file (`BASE_BANDS`, `GROUP_MUSCLES`, `ADHERENCE_FLOOR`, `HIGH_EFFORT`, `LOW_EFFORT`, `SKIP_RATE_LIMIT`). The Progress charts read it through `frontend/src/stats/bands.ts`. `coach/config.test.ts` and `frontend/src/stats/bands.test.ts` fail when the two disagree (every experience and goal).

### Block memory

Three tables in the baseline migration hold what the generator needs to avoid repeating itself. The live app still reads `schedules` and `sessions`. `coach:run` writes all of them in one transaction (see "Saving a block").

| Table | Holds |
|---|---|
| `blocks` | One row per training block: `number`, `phase`, dates, `status` (active or archived), `source` (`coach` or `legacy`), model and prompt metadata. Unique on `(user_id, number)` |
| `block_exercises` | One row per exercise in a block, keyed by the bank id, with day and slot index, role, pattern, sets, rep range and rest |
| `session_notes` | Free-text feedback for the next block; the generator reads rows where `consumed_at IS NULL` |

`coach/history/ledger.ts` reads them:

- `loadBlockHistory`: the last `HISTORY_BLOCKS` = 12 blocks, newest first.
- `exerciseLedger`: blocks used, current streak, last slot.
- `lastBlockSlots`: anchors come only from `coach` blocks.
- `phaseHistory`.

`npm run backfill:blocks -- --user <person> --dir <folder>` is the one-off import of `<folder>/current_schedule.md` and `past_workouts.md` as `legacy` blocks (phase `volume`, so the first v2 block is `intensity`). Duplicate block numbers keep the latest `From:` date. Any name the bank cannot resolve stops the import without writing. A second run inserts nothing. Use `--dry-run` first.

### Choosing exercises (no model)

`buildCandidates` turns the skeleton into up to 6 ranked candidates per slot. `repairSkeleton` drops slots nothing can fill (with an `unreachable` warning naming the pattern and the muscle groups that lose volume). `prepareSkeleton` runs both and re-keys the candidates. `chooseDeterministic` picks one per slot. `validatePlan` checks the result. The Claude step chooses among the same candidates and is validated by the same function.

- **Pool filter:** pattern, role, equipment (all keys owned, none avoided), no `contra` tag blocked by the injuries (`INJURY_BLOCKS` in `coach/config.ts`), not in the drop list. An empty `main` pool retries as `secondary`, then `accessory`.
- **Rotation:** a `main` slot is anchored to the exercise the newest `coach` block used there (volume and intensity phases) while it is still allowed. A stall never breaks an anchor: the facts say to add load. A stalled exercise elsewhere is rotated out when its pool has another choice, at most 3 per block. Backfilled `legacy` blocks never anchor. Other slots avoid the exercises of the newest two blocks (a `secondary` lift may stay one extra block, never a third), re-admitting the least recently used until three remain. Ranking is never used, then the person's rating (liked, neutral, disliked; see "Preferences"), then oldest, then more differing `variation` tags, then id. A `main` lift rated Not for me is not anchored again. A pool under 3 entries raises a `pool_starved` warning.
- **Validator** (`coach/select/validate-plan.ts`; to add a rule, add it there with a severity and a test):
  - hard: `slot_filled`, `from_candidates`, `equipment`, `injury` (both recomputed from the bank, not from the candidates), `time` (skipped for a day the skeleton already warned about), `core_last`, `block_number`;
  - soft: `volume` (real exercise muscles against the bands), `novelty` (at least 60 percent of rotating slots with 3 or more candidates change), `weekly_repeat` (an exercise at most twice a week).
- **Fallback:** `chooseDeterministic` takes the best-ranked candidate, breaking ties with a generator seeded by `seedFor(userId, blockNumber)` and the slot. It skips exercises already used in the week, then repairs novelty and weekly-repeat violations with at most 50 swaps. Volume outside a band comes back as a warning: swapping is used only for novelty and weekly repeats, so fallback plans can carry standing soft `volume` warnings (for example Back a set or two over its band) until a later spec adds volume repair. The result also lists `unreachable` (slots dropped because nothing fits the profile) for the app to show. It throws `NoValidPlanError` only for a hard violation.
- **Known injury gaps:** the table is only as strong as the bank's `contra` tags. A knee-extension machine is allowed under a knee injury, hinges, abductors and single-leg work under a hip injury, and `other` blocks nothing. The person handles these with the `avoid_note`, and the model step is told the injuries.

### The Claude step (dry run)

`generateBlock` (`coach/model/generate.ts`) is the only place a model is used. It chooses one exercise per slot from the candidates and writes a brief per session and a note for the block.

Flow:

1. Build the user message (`coach/model/prompt.ts`).
2. Call the model (Claude by default; `COACH_PROVIDER`, see "Other providers") with one `submit_block` tool the prompt tells it to call (`coach/model/llm.ts`, `@anthropic-ai/sdk`; `coach/model/openai.ts` for the other provider). `tool_choice` is `auto` because a forced tool is a 400 on the current Sonnet and Opus models, so an answer without the call is rejected and retried.
3. Check the answer against the tool schema (`coach/model/schema.ts`), then with `validatePlan`.
4. Retry up to 3 times, quoting the violations. After a rejected attempt the retry message lists the rejected choices (slot to id).

The tool schema lists, per slot, an enum of that slot's candidate ids, so the model cannot name an exercise outside the list. Anchored slots and slots with a single candidate are filled by code. An answer is sent back only for a schema error, a hard violation, `novelty` or `weekly_repeat`. A soft `volume` miss is accepted at once and kept as a warning, because the sets are sized in code after the choice.

If the model fails three times, cannot be reached, or leaves a `novelty` or `weekly_repeat` violation, the deterministic fallback supplies the choices and the result says why (`fallbackUsed`, `fallbackReason`).

| Setting | Value |
|---|---|
| 429 or 529 | Retried after 2 s then 8 s; does not count as an attempt |
| 400, 401, 403, 404 | Not retried; the run goes straight to the fallback with the reason |
| `MAX_RUN_INPUT_TOKENS` | 60000: a run stops asking once another call, including the retry text, would pass it |
| `REQUEST_TIMEOUT_MS` | 120 s, sized to the 8192-token output cap; the call is not streamed |
| `COACH_EFFORT` | `low`, `medium` (default), `high`, `off` (send no effort); overrides the thinking effort |

Each run logs its attempts, last stop reason and tokens, and a fallback at warn level (`warning: fallback used (cause): reason`). The result carries `model`, `promptVersion`, `inputHash`, `usage`, `attempts`, `stopReason` and `warnings`.

- **Dry run:** `npm run coach:generate -- --user <person>` reads the profile, history, session facts and pending `session_notes`, prints one JSON object and writes nothing. `--fallback-only` skips the model (no key needed); `--model <id>` or `COACH_MODEL` picks the model. Otherwise it needs `COACH_API_KEY`. Facts count only sessions owned by the user (ownerless sessions logged before sign-in count after they are claimed).
- **Not in the prompt on purpose:** sets, reps, rest, volume bands, time budgets, the deload and the stall rule. Code decides and tells the model only the result in `facts`. `coach/model/prompts/system.md` states the hard rules once (candidate ids only, no repeat in a day or past twice a week, at least 60 percent of rotating slots changed; code enforces them), then how to decide within them (notes, progress from `last_time`, variety, favourites), how to write briefs and the block note, the flag codes, and to treat the athlete's free text as information. Each slot lists its candidates as an id to name object, best first. The model is never asked what changed since the last block, because the input does not carry the previous block.
- **Untrusted text:** the athlete's notes and pending session notes go only inside `<athlete_notes>`, `<athlete_remarks>` and `<prior_block_notes>` with `<` and `>` escaped. The `athlete` object has no free text. The previous block's coach note is never replayed. Model-written text is stripped of tags, markdown links, `scheme:` links, web addresses and control characters (comparisons such as `RPE < 8` survive) and capped; a brief or note empty after that is rejected and retried. At most the newest 10 pending session notes are sent, each cut to 500 characters.
- **Versioning:** a change to the system prompt or the tool contract bumps `PROMPT_VERSION` in `coach/config.ts` (currently `coach-3.3.2`), recorded in every result.
- **Not yet:** the in-app preview, approve or regenerate button, and showing the four-week plan, the deload week or the block note in the app (stored in `blocks.coach_note` and `schedules.content.coach_note`).

### Saving a block (`coach:run`)

```bash
npm run coach:run -- (--all-expired | --user <person>) [--fallback-only] [--model <id>] [--dry-run]
```

A flag value that starts with `--` is an error, so `--model --dry-run` cannot turn a preview into a save. The CLI is `coach/cli/run.ts`; the loop is `coach/run/batch.ts`. Per person it runs `buildForUser` (`coach/run/run.ts`, the same code as `coach:generate`), `planToSchedule`, `saveBlock`.

- It prints one JSON object with `saved`, `skipped` and `failed` people (progress goes to stderr). It exits 1 only when someone failed; one person's failure never stops the others.
- `--dry-run` runs everything except the save and says so.
- `--user` (an id, an id prefix of 8+ hex characters, or an email) builds for that person whether or not they are due.
- After the block step every run enriches each live schedule that still lacks slots (`enrichSchedules` in `batch.ts`, each person in their own transaction, no model call, not counted toward `COACH_MAX_USERS_PER_RUN`). The JSON summary lists them in `enriched` and the ones left alone in `enrichSkipped` (`refused`: `enrichForUser` found it unsafe; `failed`: an error, person `''` when the step itself could not start). The job summary shows them and each is an alert reason (`not_enriched`). An error in the step never loses the summary of the blocks saved before it.
- `coach:run --enrich-only [--user <person>] [--dry-run]` runs only that step: no block, no key needed, no side checks. It exits 1 when any schedule was refused or failed.

Rules:

- **Who is due** (`coach/history/due.ts`): not removed, bound, onboarded, and `schedules.to_date` missing or `<=` tomorrow. "Tomorrow" is the person's own: `now` is read in their IANA zone (`preferences.timezone`, set by the app with `set_timezone`; UTC while unset or unknown). See "Time zones".
- **Dates:** the swap is immediate, so `from_date` is today **in the person's time zone** (`todayIn(tz, now)` in `coach/dates.ts`; UTC when unset) and `to_date` is 27 days later. A person whose block ends tomorrow loses its last day or two: the new block starts the day it is saved, and the title (the localStorage key and `sessions.workout`) changes at once.
- **The save** (`saveBlock`, `coach/run/persist.ts`) is one transaction:
  - archive the active block;
  - insert `blocks` (`source` `coach`, status `active`, phase, dates, `coach_note`, model, prompt version, input hash) and one `block_exercises` row per slot;
  - upsert `schedules`, insert a `schedule_history` row;
  - set `consumed_at` on the pending `session_notes` the model was shown (the newest `MAX_SESSION_NOTES` non-blank ones; none when the plan was chosen without a model, so they wait for the next block; a note written meanwhile also stays pending);
  - reset `preferences.resubmit_count`.

  Any failure rolls everything back. A second save of the same block number fails on `UNIQUE (user_id, number)` and changes nothing; `coach:run` reports that person as skipped.
- **A new block is live at once.** The previous one stays in `schedule_history` and as an archived `blocks` row. If the model fails or leaves a `novelty` or `weekly_repeat` violation, the fallback plan is saved and `fallbackReason` and `fallbackCause` (`unavailable`, `rejected` or `quality`) say why. **One exception:** in an `--all-expired` run, when the model could not be reached or answered with an HTTP error (`unavailable`) and the person's live block has not ended (`to_date >= today`), nothing is saved. The person is `skipped` with the reason and the next daily run tries again. Once the block has ended, or there is none, the fallback is saved so nobody is left without a plan. `--user` and `--fallback-only` always save. A hard violation (`NoValidPlanError`) saves nothing for that person: `failed`.
- **Numbering and the backfill precondition:** the block number is the highest `blocks.number` plus one, and it continues the old `Workout N` titles. A person with a schedule or `schedule_history` but no `blocks` rows is **refused** (`failed`, naming `npm run backfill:blocks -- --user <person> --dir <folder>`), because a restart at "Workout 1" would reuse old keys. A person with none of the three starts at 1. Run the backfill once per person before the first `coach:run`.

### Facts from real data

`loadFacts` (`coach/history/facts.ts`) describes the stored block (`schedules.content`, the one that is ending), not the last 28 days.

- **Adherence:** workouts logged inside the block (its `block_id`, or none, and its dates) over the planned ones. Planned is the block's training days a week (without the optional `Bonus` day) clamped into the profile's `days_min`..`days_max`, times the weeks that have run (at most 4).
- **Skip rates** come from `sessions.exercises_done`: for each exercise the block planned on a day, the share of logged workouts of that day that left it out. A workout with no `exercises_done` (an older client) is ignored, never counted as skipped. An exercise needs at least 4 logged workouts before it has a rate.
- Lengths of 0 seconds or above 6 hours are excluded from the average, as in the app.
- Without a stored block the old rule applies: the last 28 days against `days_min` a week.

`adapt` turns the facts into adjustments and `adaptReasons` into the plain-language reasons stored on the schedule, which Today shows as "What changed and why" at the start of the block.

## Exercise choices: exclusions, swap options, swaps and feedback (`013`)

A person rates an exercise, leaves it out for good (Never again) or swaps it for the rest of the block from the options sheet ([ux/exercise-options.md](ux/exercise-options.md)). Tables and functions: [rls.md](rls.md). The coach reads them through `coach/history/choices.ts`.

- **Exclusions** (`loadExclusions`, table `exercise_exclusions`, reason `asked` or `hurts`): `coach/run/run.ts` unions them into `dropCandidates`, so code removes them from every candidate pool before the model or the fallback chooses: anchors, fallback choices, repair and rebalance swaps, swap options. A slot whose whole pool is excluded relaxes like an empty pool (main to secondary to accessory, then `unreachable`). `adaptReasons` words it "left out because you asked".
- **Swap options** (`optionsForSlot`, `coach/select/swapOptions.ts`): every schedule exercise stores up to `MAX_SWAP_OPTIONS = 4` alternatives (`swapOptions`: full exercises with the slot's `day_index`, `slot_index` and set count).
  - Order: first the slot's own movement pattern (its role pool, `slotPool`, with the role relaxation and stable mains), then the pattern's other roles (a main lift may swap to a secondary or accessory variation), then other patterns whose primary muscles include the slot exercise's first primary muscle.
  - One place is kept for the best same-muscle option whenever one exists: up to three same-movement options and one same-muscle option. More same-movement options fill the list when no same-muscle one fits.
  - Every option fits the equipment, avoided equipment, injuries and `dropCandidates` (exclusions and often skipped), is never on that day, and is logged like the slot exercise (`loggingKind`: a weight-and-reps lift never becomes a hold or a bodyweight exercise).
  - Each group is ranked by `rankKey`. The rotation and recent-block rules do not apply, since a swap is the person's own choice for this block.
  - Each option is sized by its own role (`roleFor`: the slot's role when allowed, else the nearest lighter, else the nearest heavier) with the phase's rep range and rest for the person's goal and session length. It records why it is offered (`match`: `movement` or `muscle`; the app shows "Same movement" or "Same muscles"). The list is empty when none fits.
  - Every schedule exercise also carries `day_index` and `slot_index`, equal to its `block_exercises` row. The database, the app and the coach address a slot only by them.
- **Enriching a live schedule** (`coach/run/enrich.ts`): a schedule saved before slots (a legacy `Workout N`, or a coach block from before migration 013) lacks `block_id`, `day_index`/`slot_index`, `swapOptions` and, for a legacy one, `id`. `enrichSchedule` adds exactly those:
  - `day_index`/`slot_index`: the positions `days[i].exercises[j]`.
  - `id`: the name resolved through the bank's names and aliases (`resolveExerciseId`, the same map as the app's `generated/exercise-ids.json`, so set keys, `last_sets` lines and Progress grouping stay the same).
  - `swapOptions`: `optionsForSlot` sized for the block's phase (`volume` for a legacy block; empty for a name that resolves to nothing).

  `enrichForUser` uses only the `blocks` row whose `number` is the title's. If it exists, its `block_exercises` must equal the content's slots (and a stored `block_id` must be its id), else nothing is written and the person is `refused`. If none exists, it inserts one (`source` `legacy`, status `active`, the content's dates, other active blocks archived as `saveBlock` does) with its `block_exercises`, in the same transaction as `UPDATE schedules SET content = $1 WHERE user_id = $2 AND content = $3` (a schedule replaced meanwhile is left alone and the insert rolls back). It does so only when the person already has a `blocks` row. Without imported history it refuses ("history not imported; run backfill:blocks first"). A schedule with `day_index`/`slot_index` on only some exercises is refused too. It never points a schedule at another block. Once enriched, `facts.ts` reads the block's planned ids, so the block feeds planned-versus-done facts and skip rates into the next one. A schedule with `block_id` and `day_index` everywhere is never touched again.
- **Swaps** (`loadSwaps`, table `schedule_swaps`, append-only; a swap is ended, never deleted): the saved schedule is never edited. The app applies the open swaps on read (`frontend/src/utils/applySwaps.ts`). `facts.ts` compares each session with the exercise planned at its `logged_at` (`plannedAt`: the original before a swap's `created_at`, the replacement until its `ended_at`), so a slot swapped mid-block gives no skip signal for either exercise and an undo leaves no trace. The ledger counts every exercise planned in the block (`plannedEver`); anchors and last slots use the plan at the block's end (`plannedAtEnd`). A swapped-away exercise is not dropped. `coach/integration/swap-slots.test.ts` checks that the app's `applySwaps` and the coach loader agree on a swap written by `swap_exercise`.
- **Feedback** (`loadFeedback`, table `exercise_feedback`, append-only): ratings with a note or the *hurts* reason written after the newest `blocks.created_at` reach the prompt as an escaped `<exercise_feedback>` block: the newest such row of each exercise, then the newest `MAX_FEEDBACK_NOTES = 10`, each note cut to `MAX_FEEDBACK_NOTE_CHARS = 300`, with exercise name and id. How the model weighs it is written once, in `prompts/system.md` ("Choosing"). *Hurts* also inserts an exclusion.
- **Preferences** (`loadPreferences`, the same table): the newest rating of each bank exercise from any block (ties on `created_at` go to the higher `id`), a map of id to a `Rating`: 1 (Good), 0 (OK) or -1 (Not for me). OK and unrated are neutral. A Not for me whose only reason is *too easy* counts as neutral: it asks for progression, not another exercise, so it neither releases an anchored main lift nor moves the exercise down. It steers the choice; the feedback notes stay context for the model.
  - **Priority order:** `rankKey` is `[used, pref, lastBlock, -different]` with `pref` 0 liked, 1 neutral, 2 disliked (an unknown id ranks `[1, 1, 0, 0]`). Novelty comes first, so a liked exercise never jumps the rotation; within a novelty group liked comes before neutral and disliked last. The candidates, the fallback, the order `rebalance` tries swaps in and the stored `swapOptions` all use it.
  - **A wrong disliked pick** (`dislikedPicks`, `coach/select/preferences.ts`, the one definition): a slot holds a disliked exercise while a liked or neutral candidate of that slot is unused elsewhere in the day and not already used twice in the week. The fallback avoids it (a liked or neutral exercise already in the week is taken again only under `MAX_PER_WEEK`). `repairDisliked` (same module) moves it to the first fitting liked or neutral candidate whose swap adds no hard, novelty or weekly-repeat violation; the fallback runs it after its repairs. `generateBlock` runs it on an accepted model plan (in the slot's list order), sizes the sets again, validates again, keeps the result only if it still passes, and records a soft `disliked_repaired` warning per moved slot. `rebalance` never swaps to a less liked exercise nor adds a wrong disliked pick. A disliked exercise is still chosen when nothing else fits. The model's briefs are kept as written, so a brief may still name the moved exercise.
  - **Released anchors:** a `main` lift the newest coach block anchored and the person disliked is not anchored again (`buildCandidates` `unanchor`; `releasedAnchors` names it). The slot gets its ranked list, where the lift comes last. It is neither a kept nor a rotated stall: it takes no place in `MAX_FORCED_ROTATIONS` and the stalled-lift reason never names it.
  - **The model:** each slot lists `liked` and `disliked` ids among its shown candidates (left out when empty). How the model weighs them, the feedback lines and what it is told of the disliked repair: `prompts/system.md` ("Choosing"; `PROMPT_VERSION` `coach-3.3.2`).
  - **The reason line:** `ratingsUsed` (`coach/select/ratingsUsed.ts`) compares the final plan with the newest coach block and says nothing when there is none. Swapped out: a released anchor or a disliked exercise of that block that left the plan entirely (one moved to another slot is not named). Brought in: a liked pick, new to its slot, that would not have won without the preference term (another candidate ranks as well or better on the rest of `rankKey`); a pick rotation alone explains is not credited. When any applies, `adaptReasons` adds "Used your ratings: swapped out …; brought in …" with at most three names and "and N more" (`ratings_used`).
- **Eval:** the `exclusions` validator fails a plan that uses an excluded exercise or stores a swap option that breaks equipment, injury or exclusion rules. The profiles `exclusions-anchored-main-4d` and `exclusions-injury-knee-3d` carry exclusions. A case's `ratings` (id to 1, 0 or -1, checked against the bank) apply to its own block as a run applies preferences. The soft `preferences` validator reports a wrong disliked pick by `dislikedPicks`; `ratings-disliked-anchor-4d` (a disliked anchored main) and `ratings-likes-dislikes-3d` carry ratings.

### What the coach learns from, and the test that proves it

Every signal is read from the database at each block (no hidden state). The right column is the test that fails if the signal stops changing the next block.

| What the person does | What changes | Test |
|---|---|---|
| Rates an exercise (Good, OK, Not for me) | Ranking, released anchors, the "Used your ratings" line | `coach/integration/ratings.test.ts` |
| Never again (exclusion) | Removed from every pool | `coach/integration/feedback-loop.test.ts` |
| Rates a workout hard twice in a row | Early deload | `coach/integration/feedback-loop.test.ts`, `coach/plan/adapt.test.ts` |
| Misses workouts, comes back after a gap | Bonus day dropped, a lighter returning block | `coach/plan/adapt.test.ts`, `coach/history/facts.test.ts` |
| Skips an exercise (over 30 percent of workouts, seen in at least 4) | Dropped from the pools | `coach/plan/adapt.test.ts`, `coach/history/facts.test.ts` |
| Stops progressing on a lift (build weeks) | Rotated out unless it is an anchored main | `coach/history/sets.test.ts` |
| Logs sets | "Last time" lines in the prompt and the app | `coach/history/sets.test.ts` |
| Swaps an exercise | Counted as the replacement, never as a skip | `coach/history/facts.test.ts` |

Not measured: whether the changed blocks make people stronger. That needs real users and time ([coach-quality.md](coach-quality.md)).

### Set data and stalls

A model-path run sizes sets after the model answers (`rebalance` inside `generateBlock`, exercises as the model chose them), so a weekly volume that misses its bands no longer sends the model back for another attempt.

Set data (`session_sets`) feeds the coach in two places:

- `history/sets.ts` finds stalled exercises. Only sessions of the last 8 weeks and of build weeks count. A session in a deload week of its block (from `week_plan`/`deload_weeks` or, without them, the last 7 days of the block, by its own dates) is ignored, and so is one that cannot be placed in a block. There must be at least four, and the best set of each of the last two must be no better than every one before it. A stall never evicts an anchored main lift (the facts line says to add load). At most 3 stalled exercises are rotated per block. Only keys that exist in the exercise bank are used anywhere. The stalled list fills `Facts.stalledExerciseIds`; what `adapt` and the block's "rotated" line report is what the candidates really rotated.
- The same file gives the prompt a one-line `last_time` summary for each candidate exercise.

## Plan quality and the eval

[coach-quality.md](coach-quality.md) holds the audit (what is weak and why), the before and after pass rates and what is unmeasured. The tool is `coach/evals/`:

- named profiles (`profiles/*.json`);
- hard validators as pure functions (`validators.ts`, held to the windows and lists in `standards.ts`);
- a runner that generates a block per profile with the deterministic planner, scores it and writes `coach/evals/report.md`.

Each validator is marked independent (judged against a standard written apart from the planner) or a consistency check of shared logic. The headline counts only the independent ones.

```bash
CEBOLA_NO_DOTENV=1 npm run coach:eval                       # offline: no key, no database, no model call; rewrites report.md
CEBOLA_NO_DOTENV=1 npm run coach:eval -- --case <name> --print   # one profile, report on screen
CEBOLA_NO_DOTENV=1 npm run coach:eval -- --record-simulated      # rewrite coach/evals/recorded/simulated/ (simulated model answers)
COACH_API_KEY=... npm run coach:eval -- --judge          # prints the cost estimate and stops (no --yes-spend)
COACH_API_KEY=... npm run coach:eval -- --judge --yes-spend --max-usd 2   # spends: scores each plan with the rubric in coach/evals/rubric.md
COACH_API_KEY=... npm run coach:eval -- --judge --yes-spend --max-usd 15 --prompt-a before --prompt-b current   # asks the model for a block per profile with each prompt, then judges both
```

The judge is opt-in three times over (`--judge`, `--yes-spend`, a key set in the shell; the repo `.env` is never read). It never starts in CI or inside a test. It prints an estimate first, refuses when the worst case is above `--max-usd` (default 2; a generation counts at all 3 attempts and every re-sent input), asks for a single attempt when the budget left is below one worst-case call, stops mid-run if the real spend passes the cap, records a failing profile with no score, and always prints the comparison and the real cost.

`--prompt-a` and `--prompt-b` take `before` (the system prompt and user message of `coach-2.0.2`, in `coach/fixtures/legacy/prompt-2.0.2/`), `current`, or a file path (a different system prompt with the current message).

The judge and the generation use the coach's provider (`COACH_PROVIDER`, `provider.ts`). The judge scores through one `submit_scores` tool call at the provider's default effort. With an OpenAI-compatible provider there is no default model: pass `--model` and `--judge-model` (or set `COACH_MODEL`), or the run stops before any spend. A model with no price in `coach/model/prices.ts` also stops it, unless `COACH_PRICE_INPUT_PER_MTOK` and `COACH_PRICE_OUTPUT_PER_MTOK` (US dollars per million tokens, positive, both set) give the price. They apply only to an unlisted model; an invalid value is an error.

## Other providers

The model call sits behind one interface (`ModelClient`, `coach/model/llm.ts`): a system prompt, messages and one `submit_block` tool in; the tool input, token usage and stop reason out. `COACH_PROVIDER` picks the implementation:

| `COACH_PROVIDER` | Needs | Notes |
|---|---|---|
| `anthropic` (default) | `COACH_API_KEY`; `COACH_MODEL` optional (default `claude-sonnet-5-5`) | The prompt, the thinking effort and the eval baseline were built and measured on Claude |
| `openai-compatible` | `COACH_API_KEY`, `COACH_BASE_URL` (the root before `/chat/completions`, e.g. `https://api.openai.com/v1`), `COACH_MODEL` (no default) | Any server that speaks the OpenAI chat-completions protocol with function calling: OpenAI, Azure OpenAI, Gemini's compatible endpoint, OpenRouter, a local Ollama or vLLM. One `fetch`, no SDK |

The key has one name for every provider, `COACH_API_KEY`. In GitHub Actions set the **secret** `COACH_API_KEY` and, for another provider, the repository **variables** `COACH_PROVIDER`, `COACH_BASE_URL`, `COACH_MODEL`. `npm run doctor` checks the set for the chosen provider.

Unchanged: the candidate pools, the validators, the retry loop and the deterministic fallback. A model that names an exercise outside the list, sends non-JSON arguments or skips the call is rejected and retried like any bad answer; after the last attempt the fallback writes the plan.

Changed: the plan quality. The prompt was tuned and evaluated on Claude. `npm run coach:eval` (offline) checks the validators and `coach:eval -- --judge` runs through the same provider, but the judge is itself a model. Before trusting the scheduler, read a few of its justifications and compare a few `coach:generate` dry runs by eye.

The run summary's cost estimate shows "unknown" for a model with no entry in `coach/model/prices.ts` (the judge eval takes `COACH_PRICE_INPUT_PER_MTOK` and `COACH_PRICE_OUTPUT_PER_MTOK`). A server that returns no `usage` block makes the summary show zero tokens and $0 for real calls.

**Privacy.** With another provider, the people you invite send their training answers and notes to that provider, not to Anthropic. The privacy notice (`frontend/src/content/privacy.ts`) names Anthropic: change it, and `TERMS_VERSION`, before you switch.

## Monthly automation

GitHub Actions runs daily at 08:00 UTC (`.github/workflows/generate-workout.yml`; the file keeps its name). It sets up Node 22, runs `npm ci` and `npm run coach:run -- --all-expired`, which builds and saves a block only for people whose schedule has expired or ends tomorrow, so most days it does nothing. A second run the same day changes nothing, because a saved block is no longer due.

- Secrets: `COACH_API_KEY` and `DATABASE_URL` (the transaction pooler).
- Only one run goes at a time (a `concurrency` group), so a manual dispatch that overlaps the daily run waits instead of paying for the model calls twice.
- The job has a 30-minute timeout, `contents: read` and `issues: write` (for the alert below), and commits nothing.
- Manual run: **Actions → Generate Monthly Workout → Run workflow**. Tick `dry_run` to build every plan and save nothing. Fill `user` to build for one person, due or not. Tick `enrich_only` to run only the enrichment of live schedules (`--enrich-only`; with `dry_run` it reports and writes nothing; such a run never edits or closes the `coach-run` issue).

**Cost guard.** `coach:run --all-expired` refuses to start (exit 1, nothing built) when more people are due than `COACH_MAX_USERS_PER_RUN` (default 25; the repository variable of that name sets it for the workflow). Each saved block logs the person's input and output tokens and an estimated dollar cost. The JSON summary carries them per person (`inputTokens`, `outputTokens`, `estimatedUsd`) and for the run (`usage`). Prices are in `coach/model/prices.ts`; an unknown model prints no cost rather than zero. Set your provider's spend limit for the API key (Anthropic: Console, Settings, Limits): [runbooks/security.md](runbooks/security.md).

**Alerts.** `coach:run` takes `--summary-file <path>` and `--alert-file <path>`. It writes a markdown summary (the job page shows it) and a JSON payload `{ alert, title, reasons, body, counts, dryRun }` (`coach/run/alerts.ts`, tested in `alerts.test.ts` and `cli.test.ts`). `alert` is true when anyone failed, was skipped, got a **model-run fallback**, or is onboarded with no schedule after the run, or when the run died before it had a summary. A `--fallback-only` run asked for its fallback, so that is not an alert. The workflow opens or updates one issue labelled `coach-run` from `body` and closes it on the first full, real, clean run. Everything in the body is cleaned first (`clean`: no backticks, `@`, links, emails, tags or newlines, 240 characters at most) and people appear as 8-hex short ids only (never a name or an email). What each line means and what to do: [runbooks/model-down.md](runbooks/model-down.md).

## Time zones

A person's IANA zone is `preferences.timezone` (migration `012`; unset means UTC).

**App side.**

- The app sends the zone with `set_timezone(tz)` the first time it opens with a profile (also while the first block is still being built, so even that block is dated in the person's zone) and whenever the phone's zone differs from the last one the server accepted. `set_timezone` accepts only `UTC` and names of the form Area/City that are in `pg_timezone_names`, and answers as values.
- The device remembers the accepted zone per person in `cebola_timezone:<userId>` and a refused name in `cebola_timezone:<userId>:refused` so it is not retried every launch. `clearUserData` removes both.
- It is a lazy chunk and never blocks. The first render already uses the remembered zone (`main.tsx`).
- The app buckets days with `localDay` (`frontend/src/stats/localDay.ts`), which uses the zone the app was told (`setDayZone`: the server's zone once accepted, the remembered one while it cannot be sent, else the device's). `localToday`, History and the heatmap (`utils/statsUtils.ts`) do too, and so does the streak.
- `enrollment()` is untouched: `preferences` is readable by the person, so the column needs no new function.

**Coach side.** `buildForUser` reads the zone (`BuiltBlock.timezone`) and computes everything by `todayIn(tz, now)`: `dueUsers` (per person), `from_date` and `to_date`, and the "model unavailable but the block has days left" skip. `now` is injectable in `runBatch` (`now`, or `today` for one fixed date). The run's alert issue lists anyone whose stored zone this runtime does not know.

Tests cover midnight and daylight-saving changes in Europe/Lisbon, America/New_York, Pacific/Auckland and Asia/Kolkata (`coach/dates.test.ts`, `coach/history/due.test.ts`, `frontend/src/stats/localDay.test.ts`).

The daily run is at 08:00 UTC. For a zone far ahead (Auckland), a block that ended "yesterday" there is built the next morning there at the latest, and a block never starts on a day that has not begun for the person.

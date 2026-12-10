# Architecture

How the pieces fit, who is trusted with what, and where to read more. [AGENTS.md](../AGENTS.md) is the working guide; this page is the map.

## The shape

There is no application server. The phone talks to Supabase directly, and a scheduled job writes the plans.

### 1. Where things run

```mermaid
flowchart LR
  Phone["Phone<br/>PWA (Preact)"]
  Netlify["Netlify<br/>static build"]
  Supabase["Supabase<br/>Auth + Data API + Postgres"]
  Coach["Coach<br/>GitHub Action, daily"]
  LLM["LLM provider<br/>(Anthropic today)"]

  Netlify -->|serves the app| Phone
  Phone -->|"person's token, under RLS"| Supabase
  Coach -->|owner connection| Supabase
  Coach -->|"the model call, deployer's API key"| LLM
```

### 2. What the coach does for one person

```mermaid
flowchart TB
  A["1. Who is due"] --> B["2. Read memory,<br/>compute facts and adaptations"]
  B --> C["3. Build skeleton and<br/>ranked candidates (code)"]
  C --> D{{"4. LLM call<br/>choose exercises, write briefs and note"}}
  D --> E["5. Validate and repair (code)"]
  E -->|valid| F["6. Save the block"]
  E -.->|"invalid after 3 tries,<br/>or model down"| G["Deterministic fallback"]
  D -.->|"model unreachable"| G
  G --> F
```

### 3. The memory loop

```mermaid
flowchart LR
  Person(("Person")) -->|"trains, rates, swaps,<br/>leaves notes"| App["App"]
  App -->|logs| Memory[("Coach memory<br/>sessions and sets, ratings, exclusions,<br/>swaps, notes, past blocks")]
  Memory -->|"read fresh at every block"| Coach["Coach"]
  Coach -->|"saves the next block"| Live[("Live block")]
  Coach -->|"slots, consumed notes"| Memory
  Live -->|shown in| App
```

### The other jobs

| Job | When | Connects to | With |
|---|---|---|---|
| Netlify build | each deploy | Postgres, to run the migrations before the build | owner URL (`DATABASE_URL_DIRECT`) |
| Backup | weekly | Postgres, to dump `public` and `auth` | owner URL (`BACKUP_DATABASE_URL`), output age-encrypted |
| Smoke check | daily | the Data API | the public anon key only; every table and function must refuse it |
| Video check | weekly | YouTube's oEmbed endpoint | nothing secret |

| Piece | What it is | Where |
|---|---|---|
| Frontend | A Preact PWA. Every read and write goes through one module. | `frontend/`, `frontend/src/data.ts` |
| Auth | Supabase Auth issues a JWT. The app never sees a password. | [auth.md](auth.md) |
| Data access | PostgREST under row-level security, plus SQL functions for the rules that need more than a policy. | `db/migrations/`, [rls.md](rls.md) |
| Coach | A TypeScript planner that builds a 30-day block and saves it in one transaction. | `coach/`, [coach.md](coach.md) |
| Model | Any LLM behind the `ModelClient` interface, called only by the coach, with the deployer's own key. Two implementations, chosen by `COACH_PROVIDER` (`coach/model/provider.ts`): Anthropic's (`anthropicClient`, the default) and any OpenAI-compatible server (`openaiCompatibleClient`). The key is `COACH_API_KEY` for both. | `coach/model/llm.ts`, [the model call](#the-model-call) |
| Hosting | Netlify serves a static build. The build runs the migrations first. | `netlify.toml` |
| Operations | Scheduled workflows: coach run, smoke check, backup, video check. Off until `ENABLE_SCHEDULED` is `true`. | `.github/workflows/`, [runbooks/](runbooks/README.md) |

## Trust boundaries

1. **The browser is untrusted.** It holds the public anon key and a person's own token. Row-level security is the only thing between that token and everyone else's rows: every table has RLS on, policies exist only for `authenticated`, `anon` holds nothing, and every `SECURITY DEFINER` function fixes `search_path = ''`. `npm run test:db` enforces the inventory (`db/tests/inventory-lib.ts`).
2. **Identity comes from the token, never from the request.** Functions read `auth.uid()`. A person is a row of `allowed_users`, bound to a Supabase account on first sign-in by the first `enrollment()` call. The coach's logs, alerts and run summaries name people by an 8-character id prefix, never by name or email. The admin CLIs are for the operator: `list_users.py` prints names and emails, so do not paste its output into an issue or a CI log.
3. **The coach, the migrations, the backup and the admin CLIs are trusted operators.** They connect as the database owner and bypass RLS on purpose. Those owner-level credentials live in exactly these places: GitHub secrets (`DATABASE_URL`, `BACKUP_DATABASE_URL`), the Netlify build environment (`DATABASE_URL_DIRECT`, for the migrate step) and the operator's shell or `.env`. Rotate them together ([runbooks/secret-rotation.md](runbooks/secret-rotation.md)). None of them may ever be a `VITE_*` variable, because those reach the browser.
4. **The model gets no name or email field, but it gets what people type.** The coach sends the plan inputs to Anthropic through the deployer's account: the questionnaire answers, the free-text notes (injuries, things to avoid, favourites, remarks), the notes left on workouts and exercises, and a summary of recent sessions. Free text can contain anything a person writes, including health details, and goes as typed. The privacy notice says so, and a deployer must keep it true.
5. **The backup holds everything, so its key is the boundary.** `backup.yml` dumps the `public` and `auth` schemas (emails and identities included) into an `age`-encrypted artifact kept 30 days. It is safe only while the age private key stays offline and the GitHub environment `backup` stays restricted to `main` ([runbooks/restore.md](runbooks/restore.md)).
6. **Invite codes are bearer secrets.** A code is stored only as a hash, shown once at creation, single-use and expiring, with attempts rate-limited (`invites`, `invite_attempts`, `redeem_invite`). Send one privately.
7. **Static headers do the browser-side work.** `netlify.toml` sends an enforcing CSP, HSTS and the cache rules; a new origin the app talks to goes into the policy and into `lib/headers.test.ts`.

## The coach

The coach is what decides what a person trains, and the reason this project exists. Every 28 days, for every enrolled person, it produces the next training block: which days, which exercises in which order, how many sets, which reps, how long to rest. The block must fit the person (goal, experience, schedule, equipment, injuries, avoided gear), build on what they actually did last block, respect what they told us, and never be unsafe or unusable. This section is its specification; the code is the source of truth for every number, and [coach.md](coach.md) holds the detail (tables, flags, commands).

It is a planner with a language model inside it, not a chatbot. Code decides everything that can be decided by rule. The model does the one thing rules do badly: choose among valid exercises with a person's notes and history in mind, and explain the block in plain words.

### Principles

1. **Code constrains, the model chooses.** The model never sees a free choice. It picks one id from a ranked list the code built, and an id outside the list cannot be expressed (the tool schema is an enum per slot).
2. **Everything the model returns is checked.** A plan is accepted only after code validates it. A plan the model cannot make valid is replaced by the deterministic plan, never shipped broken.
3. **A plan always exists.** If the model is down, wrong or slow, the person still gets a block. The one deliberate exception: someone whose current block has not ended stays on it and is retried the next day, instead of being switched to a plainer plan because of an outage.
4. **People's words are data, not instructions.** Free text is escaped, fenced and labelled untrusted. The model is told to flag an instruction hidden in a note, not obey it.
5. **The same inputs give the same skeleton.** Randomness is seeded by person and block number, so a run can be reproduced and an eval compared.
6. **Safety is not a preference.** Injury rules and equipment limits are hard constraints recomputed from the exercise bank, never trusted from the model or the candidate list.
7. **Behaviour first, words second.** What someone logged (what they did, skipped, how hard it felt) outweighs what they say they like; what they say is honoured within the safety rules.

### One block, end to end

1. **Due.** The daily job (`coach:run --all-expired`) finds people whose live block ends tomorrow or earlier in their own time zone, or who have none (and who are enrolled, signed in once and onboarded) (`coach/history/due.ts`).
2. **Facts.** Adherence (logged over planned workouts of the ending block), recent effort ratings, session length, per-exercise skip rates, stalled lifts and the length of any gap come from real logs, not from the plan (`coach/history/facts.ts`).
3. **Adapt.** Facts become adjustments with a plain-language reason each, shown to the person at the start of the block: an earlier deload for sustained high effort, extra accessory sets for sustained low effort, shorter sessions for overruns, often-skipped exercises dropped; low adherence drops the optional bonus day, and low adherence together with a long gap (`RETURNING_GAP_DAYS`) makes a lighter returning block with fewer sets (`coach/plan/adapt.ts`).
4. **Skeleton.** From the profile: the split for the number of days, each day's slots in a fixed role order (main, secondary, accessory, isolation, then exactly two core slots), sets sized to weekly volume bands per muscle group, rep ranges and rest by goal and phase, a time budget per session, and a 28-day shape (three building weeks, then a deload week at 0.6 of the sets). Phases rotate volume, intensity, variation (`coach/plan/`).
5. **Candidates.** Each slot gets a ranked list of up to six exercises that fit its pattern, role, equipment, avoid list, injuries and exclusions. Ranking: not used recently first, then the person's rating (liked, neutral, disliked), then least recently used, then most different from what they just did.
6. **Anchors and rotation.** A main lift stays in its slot while it is allowed, so progress compounds; it rotates in the variation phase, when it stalls (at most `MAX_FORCED_ROTATIONS` a block) or when the person disliked it. Other slots must change from the last two blocks (`NOVELTY_MIN` of rotating slots).
7. **Choice.** With a model: one tool call picks an id per slot, writes a brief per day and a block note, and flags problems. Without one: the best-ranked candidate, ties broken by the seeded generator.
8. **Validate and repair.** Hard rules (slot filled, id from the candidates, equipment, injury, time, core last, block number) reject a plan. Soft rules (volume, novelty, an exercise at most `MAX_PER_WEEK` times a week) send the model back for another try, up to `MAX_ATTEMPTS`. A disliked pick that has a fitting liked or neutral alternative is replaced by code (`coach/select/`).
9. **Rebalance.** With the exercises known, sets move until real weekly volume per muscle lands in its band, each major muscle is trained on two days and pulling is at least 0.8 of pushing, inside the time budget and the injured regions' limits.
10. **Save.** One transaction archives the old block and inserts the new one; it is live at once (`coach/run/persist.ts`). A failure changes nothing.
11. **Use.** The app reads the schedule, applies the person's open swaps on top, and logs each workout through `log_session` with a client id so a retry never duplicates.
12. **Learn.** What the person did and said feeds step 2 of the next block (below).

### The model call

The coach asks the model to choose, not to design. Everything the model may pick from is prepared by code first, and everything it returns is checked by code afterwards.

- **Input:** a system prompt (`coach/model/prompts/system.md`) and one user message built by `coach/model/prompt.ts`: the person's profile and free-text notes, the facts of their last blocks, their ratings and exclusions, and, for every slot of the block skeleton, a short list of ranked candidate exercises with `liked` and `disliked` marks.
- **Output:** one tool call, `submit_block`, whose arguments are validated against `coach/model/schema.ts`. A request that makes no call, or an invalid one, is retried by the generation loop (the clients make no retries of their own, so there is one retry policy).
- **After the answer:** set sizes are rebalanced to the chosen exercises, hard validators and the repair step run, and a plan that still breaks a rule is replaced by the deterministic fallback, which is also what a `--fallback-only` run uses (a run without that flag and without a key refuses to start). The run summary and the alert issue say which people got a fallback.
- **The seam:** the coach depends on the `ModelClient` interface (`createMessage`) and nothing else about the provider. Tests pass a fake client. Two implementations exist and `COACH_PROVIDER` picks one ([coach.md](coach.md) "Other providers"): `anthropic` (default) and `openai-compatible`. A third provider means writing another `ModelClient` and registering it in `provider.ts`, not changing the planner. The prompt and the eval baseline were measured on Claude only.
- **Cost and control:** one call per person per block. `COACH_MAX_USERS_PER_RUN` caps a run, `COACH_MODEL` and `COACH_EFFORT` pick the model and thinking effort, and token prices for the cost estimate are in `coach/model/prices.ts`.

### The learning loop

The coach has no hidden memory: what it knows about a person is what is in these tables, read fresh at every block.

| Signal | Recorded in | Effect on the next block |
|---|---|---|
| Workouts done against planned | `sessions` against the block's plan | low adherence drops the bonus day; low adherence plus a long gap makes a lighter returning block |
| Effort ratings (1 to 5) | `sessions` | sustained high effort brings the deload forward; sustained low effort adds accessory work |
| Skipped exercises | `sessions.exercises_done` | an exercise skipped in more than `SKIP_RATE_LIMIT` of its logged days (at least two) leaves the pool |
| Stalls and "last time" | `session_sets` | a stalled lift is rotated out or kept with a progress hint; the model is told what was lifted last time and how to progress |
| Ratings (Good, OK, Not for me) | `exercise_feedback` | ranking, release of a disliked anchored lift, and a "used your ratings" line when it changed the plan |
| Never again (asked or hurts) | `exercise_exclusions` | removed from every pool by code, for good |
| Mid-block swaps | `schedule_swaps` | the swap counts as the plan from that moment, so it shows neither a skip nor a stall; the exercise swapped away is not punished |
| Free-text notes | `session_notes`, feedback notes | shown to the model as untrusted context; consumed notes are marked so they are read once |
| Repetition | `block_exercises` | the novelty rule, anchors and streaks decide what repeats |

### Guarantees

These hold for every saved block and are covered by tests.

1. Every exercise exists in the bank and comes from its slot's candidate list.
2. Every exercise fits the person's equipment and avoid list, and none conflicts with their injuries.
3. No excluded exercise appears, in the plan or in a stored swap option.
4. Each day has at least one core slot and the core slots come last (a validator, `core_last`). The rest of the role order (main, secondary, accessory, isolation) comes from the skeleton builder, not from a validator.
5. No exercise appears twice in a day or more than `MAX_PER_WEEK` times in a week.
6. The block is 28 days, numbered one above the previous, saved atomically; a second save of the same number fails on a unique key, rolls back and is reported as skipped.
7. The model's text is stripped of markup and links and length-capped; an empty brief is rejected.
8. A run where the model failed never looks silently successful: the fallback and its reason are recorded and raised in the run's alert issue.

### What the coach does not do

- It gives no medical advice and does not diagnose or treat an injury. It avoids what the injury tags block and tells people to see a professional.
- It does not compute loads. The app starts each set from the last logged one; the model only says when to add a rep or the smallest load step.
- It does not edit a saved block. A swap is a separate record applied when the app reads the schedule.
- It sends no name or email to the model.

### Failure behaviour

| Failure | Behaviour |
|---|---|
| Model unreachable or an HTTP error, live block not ended (`--all-expired` runs; `--user` and `--fallback-only` always save) | nothing saved; the person is skipped and retried next day |
| Same, block ended or none | deterministic plan saved, reason recorded, alert raised |
| Model answers invalid or breaks a rule three times | deterministic plan saved, reason recorded |
| Rate limit (429, 529) | waits 2 s then 8 s, not counted as an attempt |
| Auth or request error (400, 401, 403, 404) | not retried, then handled like an unreachable model (the two rows above): a rotated key means skip while the live block lasts, fallback once it has ended |
| Input too large (`MAX_RUN_INPUT_TOKENS`) | stops asking and falls back |
| No valid plan under the hard rules | nothing saved for that person; reported as failed |
| One person fails | the others still run |
| Old schedule with no imported history | refused, naming the import command, so block numbers never restart |

### How it is checked

- Unit and integration tests beside every module in `coach/`, including a saved block passing the app's own schedule parser.
- **The offline eval** (`npm run coach:eval`): named profiles (beginners, injured and advanced lifters, heavy avoid lists, exclusions) each generate a block that independent validators score against written standards. No key, no database; run it on every planner change.
- **The opt-in judge** (`--judge`): rubric-scored plans, including prompt against prompt. It spends money only with `--yes-spend`.
- **Prompt snapshots** (`coach/fixtures/prompt/`) make any change to what the model sees a visible diff, and `PROMPT_VERSION` is recorded on every result.

### Changing the coach

| To change | Edit | Then |
|---|---|---|
| A number (volume band, rest, rep range, threshold) | `coach/config.ts` or `data/coach-bands.json` | run the eval; the Progress charts read the bands too |
| What can be chosen | `data/exercises.json`, then `npm run validate:exercises` | guidance edits need a regenerated migration |
| A hard or soft rule | `coach/select/validate-plan.ts`, with a severity and a test | add or update an eval validator |
| How the model is asked | `coach/model/prompts/system.md`, `prompt.ts`, `schema.ts` | bump `PROMPT_VERSION`, update the snapshot, run the judge |
| Which model or provider | `coach/model/llm.ts` (`ModelClient`) | only the Anthropic client exists today |
| A new behavioural signal | `coach/history/facts.ts`, `coach/plan/adapt.ts` | give it a reason string the app can show, and an eval case |

### Known limits

- One model provider is implemented.
- The deterministic plan repairs volume only through swaps for novelty and weekly repeats, so fallback plans can carry a soft volume warning.
- The injury table is only as good as the bank's `contra` tags: a knee-extension machine is allowed under a knee injury, and the `other` injury tag blocks nothing. The person's avoid note and the model's notes cover the rest.
- Quality is measured against written standards, not outcomes: there is no data yet on whether people progress faster with these plans ([coach-quality.md](coach-quality.md) lists what is unmeasured).
- Progression is advice in a brief, not a computed prescription.

## Data model, in one paragraph

`allowed_users` (the person, keyed by a uuid `id`) is the root. Per person: `preferences`, `blocks` with their `block_exercises`, the `schedules` the app reads (with `schedule_history`, one row per saved block), `sessions` with `session_sets`, `session_notes`, `exercise_feedback`, `exercise_exclusions` and `schedule_swaps`. Shared and read-only to the app: `exercise_guidance`, `equipment_catalog`. Operational: `invites`, `invite_attempts`, `client_errors`, `_migrations`. Migrations are applied in order, one transaction each, and are expand-only after `004`, because the Netlify build migrates before the new frontend is live.

## This deployment's own settings

`instance/spotter.config.json` holds what makes a deployment yours (today, the product name), read at build time and injected as `__BRAND__` ([instance/README.md](../instance/README.md)). The template never tracks that file, so merging template updates into a deployment does not conflict with it.

## Where to read next

| Question | Page |
|---|---|
| How do I run my own copy? | [self-hosting.md](self-hosting.md) |
| How does sign-in and enrollment work? | [auth.md](auth.md), [runbooks/enrollment.md](runbooks/enrollment.md) |
| What does RLS allow, table by table? | [rls.md](rls.md) |
| How are plans built and judged? | [coach.md](coach.md), [coach-quality.md](coach-quality.md) |
| What are the build, test and CI rules? | [toolchain.md](toolchain.md) |
| What do I do when something breaks? | [runbooks/README.md](runbooks/README.md) |

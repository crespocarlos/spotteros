# Architecture

The map of the system: pieces, trust boundaries and the coach. [AGENTS.md](../AGENTS.md) is the working guide.

## The shape

There is no application server. The phone talks to Supabase directly, and a scheduled job writes the plans.

```mermaid
flowchart LR
  Phone["Phone<br/>PWA (Preact)"]
  Netlify["Netlify<br/>static build"]
  Supabase["Supabase<br/>Auth + Data API + Postgres"]
  Coach["Coach<br/>GitHub Action, daily"]
  LLM["LLM provider<br/>(Anthropic by default)"]

  Netlify -->|serves the app| Phone
  Phone -->|"person's token, under RLS"| Supabase
  Coach -->|owner connection| Supabase
  Coach -->|"the model call, deployer's API key"| LLM
```

What the coach does for one person:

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

The memory loop: the app logs what the person does, the coach reads it fresh at every block and saves the next one.

```mermaid
flowchart LR
  Person(("Person")) -->|"trains, rates, swaps,<br/>leaves notes"| App["App"]
  App -->|logs| Memory[("Coach memory<br/>sessions and sets, ratings, exclusions,<br/>swaps, notes, past blocks")]
  Memory -->|"read fresh at every block"| Coach["Coach"]
  Coach -->|"saves the next block"| Live[("Live block")]
  Coach -->|"slots, consumed notes"| Memory
  Live -->|shown in| App
```

| Piece | What it is | Where |
|---|---|---|
| Frontend | A Preact PWA. Every read and write goes through one module. | `frontend/`, `frontend/src/data.ts` |
| Auth | Supabase Auth issues a JWT. The app never sees a password. | [auth.md](auth.md) |
| Data access | PostgREST under row-level security, plus SQL functions for rules a policy cannot express. | `db/migrations/`, [rls.md](rls.md) |
| Coach | A TypeScript planner that builds a block and saves it in one transaction. | `coach/`, [coach.md](coach.md) |
| Model | Any LLM behind the `ModelClient` interface, called only by the coach with the deployer's key (`COACH_API_KEY`). | `coach/model/llm.ts`, `coach/model/provider.ts` |
| Shared rules | What the app, the coach, the build and the scripts all read: the catalogue's loader, validator and vocabulary; the schedule's shape and a block's weeks. Outside its tests, nothing in `lib/` imports `coach/`, `frontend/` or `db/`. | `lib/catalog/`, `lib/schedule/` |
| Hosting | Netlify serves a static build. Its command builds, then migrates, and publishes only when both succeed ([runbooks/migrations.md](runbooks/migrations.md#expand-deploy-contract)). | `netlify.toml` |

Other jobs, off until `ENABLE_SCHEDULED` is `true` (runbooks: [runbooks/](runbooks/README.md)):

| Job | When | Connects to | With |
|---|---|---|---|
| Netlify build | each deploy | Postgres, to run the migrations | owner URL (`DATABASE_URL_DIRECT`) |
| Backup | weekly | Postgres, to dump `public` and `auth` | owner URL (`BACKUP_DATABASE_URL`), output age-encrypted |
| Smoke check | daily | the Data API | the public anon key only; every table and function must refuse it |

## Trust boundaries

1. **The browser is untrusted.** It holds the public anon key and a person's own token. Row-level security is the only barrier between that token and everyone else's rows: every table has RLS on, policies exist only for `authenticated`, `anon` holds nothing, and every `SECURITY DEFINER` function fixes `search_path = ''`. `npm run test:db` enforces the inventory (`db/rls-contract.ts`).
2. **Identity comes from the token, never from the request.** Functions read `auth.uid()`. A person is a row of `allowed_users`, bound to a Supabase account on first sign-in by the first `enrollment()` call. Coach logs, alerts and run summaries name people by an 8-character id prefix, never by name or email. `scripts/admin/people.ts list` prints names and emails, so keep its output out of issues and CI logs.
3. **The coach, the migrations, the backup and the admin CLIs are trusted operators.** They connect as the database owner and bypass RLS on purpose. The owner credentials live only in GitHub secrets (`DATABASE_URL`, `BACKUP_DATABASE_URL`), the Netlify build environment (`DATABASE_URL_DIRECT`) and the operator's shell or `.env.production` (read only with `--prod`). Rotate them together ([runbooks/secret-rotation.md](runbooks/secret-rotation.md)). Never make one a `VITE_*` variable: those reach the browser.
4. **The model gets no name or email field, but it gets what people type.** The coach sends questionnaire answers, free-text notes (injuries, things to avoid, favourites, remarks), notes on workouts and exercises, and a summary of recent sessions to the model provider through the deployer's account. Free text goes as typed and can contain health details. The privacy notice says so, and a deployer must keep it true.
5. **The backup holds everything, so its key is the boundary.** `backup.yml` dumps `public` and `auth` by default (`BACKUP_SCHEMAS`; emails and identities included) into an `age`-encrypted artifact kept 30 days by default (`BACKUP_RETENTION_DAYS`). It is safe only while the age private key stays offline and the GitHub environment `backup` stays restricted to `main` ([runbooks/restore.md](runbooks/restore.md)).
6. **Invite codes are bearer secrets.** A code is stored only as a hash, shown once, single-use and expiring, with rate-limited attempts (`invites`, `invite_attempts`, `redeem_invite`). Send one privately.
7. **Static headers do the browser-side work.** `netlify.toml` sends an enforcing CSP, HSTS and the cache rules. A new origin the app talks to goes into the policy and into `lib/headers.test.ts`.

## The coach

The coach produces each person's next training block when the current one ends: days, exercises, order, sets, reps, rest. The block must fit the person (goal, experience, schedule, equipment, injuries, avoided gear), build on what they did, respect what they said and never be unsafe or unusable. Detail and commands: [coach.md](coach.md). The code is the source of truth for every number.

It is a planner with a language model inside it, not a chatbot. Code decides everything a rule can decide. The model does the one thing rules do badly: choose among valid exercises with a person's notes and history in mind, and explain the block in plain words.

### Principles

1. **Code constrains, the model chooses.** The model picks one id from a ranked list the code built. An id outside the list cannot be expressed (the tool schema is an enum per slot).
2. **Everything the model returns is checked.** A plan the model cannot make valid is replaced by the deterministic plan.
3. **A plan always exists.** If the model is down, wrong or slow, the person still gets a block. One exception: someone whose current block has not ended stays on it and is retried the next day, instead of being switched to a plainer plan by an outage.
4. **People's words are data, not instructions.** Free text is escaped, fenced and labelled untrusted. The model flags an instruction hidden in a note and does not obey it.
5. **The same inputs give the same skeleton.** Randomness is seeded by person and block number, so a run can be reproduced and an eval compared.
6. **Safety is not a preference.** Injury rules and equipment limits are hard constraints recomputed from the exercise bank, never trusted from the model or the candidate list.
7. **Behaviour first, words second.** What someone logged outweighs what they say they like. What they say is honoured within the safety rules.

### The model call

The coach depends on the `ModelClient` interface (`createMessage`) and nothing else about the provider. Tests pass a fake client. A third provider means writing another `ModelClient` and registering it in `provider.ts`, not changing the planner. The prompt and the eval baseline were measured on Claude only.

After the answer, sets are rebalanced to the chosen exercises, hard validators and the repair step run, and a plan that still breaks a rule is replaced by the fallback. The run summary and the alert issue name the people who got a fallback. One call per person per block; `COACH_MAX_USERS_PER_RUN` caps a run.

### Guarantees

These hold for every saved block and are covered by tests.

1. Every exercise exists in the bank and comes from its slot's candidate list.
2. Every exercise fits the person's equipment and avoid list, and none conflicts with their injuries.
3. No excluded exercise appears, in the plan or in a stored swap option.
4. Each day has at least one core slot and the core slots come last (`core_last`). The rest of the role order comes from the skeleton builder, not a validator.
5. No exercise appears twice in a day or more than `MAX_PER_WEEK` times in a week.
6. The block runs its weeks x 7 days, numbered one above the previous, saved atomically. A second save of the same number fails on a unique key, rolls back and is reported as skipped.
7. The model's text is stripped of markup and links and length-capped; an empty brief is rejected.
8. A run where the model failed never looks silently successful: the fallback and its reason are recorded and raised in the alert issue.

### What the coach does not do

- It gives no medical advice and does not diagnose or treat an injury. It avoids what the injury tags block and tells people to see a professional.
- It does not compute loads. The app starts each set from the last logged one; the model only says when to add a rep or the smallest load step.
- It does not edit a saved block. A swap is a separate record applied when the app reads the schedule.
- It sends no name or email to the model.

### Failure behaviour

| Failure | Behaviour |
|---|---|
| Model unreachable or an HTTP error (including 400, 401, 403, 404), live block not ended (`--all-expired` runs; `--user` and `--fallback-only` always save) | nothing saved; the person is skipped and retried next day |
| Same, block ended or none | deterministic plan saved, reason recorded, alert raised |
| Model answers invalid or breaks a rule on every attempt | deterministic plan saved, reason recorded |
| Rate limit (429, 529) | waits, then retries; not an attempt |
| Input too large (`MAX_RUN_INPUT_TOKENS`) | stops asking and falls back |
| No valid plan under the hard rules | nothing saved for that person; reported as failed |
| One person fails | the others still run |

### How it is checked

- Unit and integration tests beside every module in `coach/`, including a saved block passing the app's own schedule parser.
- The offline eval (`npm run coach:eval`) scores generated blocks with independent validators. It needs no key and no database. Run it on every planner change.
- The opt-in judge (`--judge`) scores plans against a rubric and spends money only with `--yes-spend`.
- Prompt snapshots (`coach/fixtures/prompt/`) make any change to what the model sees a visible diff, and `PROMPT_VERSION` is recorded on every result.

Results and what is unmeasured: [coach-quality.md](coach-quality.md).

### Changing the coach

| To change | Edit | Then |
|---|---|---|
| A number (volume band, rest, rep range, threshold) | `coach/config.ts` or `data/coach-bands.json` | run the eval; the Progress charts read the bands too |
| What can be chosen | `data/exercises.json`, then `npm run validate:exercises` | guidance edits need a regenerated migration |
| A hard or soft rule | `coach/select/validate-plan.ts`, with a severity and a test | add or update an eval validator |
| How the model is asked | `coach/model/prompts/system.md`, `prompt.ts`, `schema.ts` | bump `PROMPT_VERSION`, update the snapshot, run the judge |
| Which model or provider | a new `ModelClient`, registered in `coach/model/provider.ts` | run the eval and compare dry runs |
| A new behavioural signal | `coach/history/facts.ts`, `coach/plan/adapt.ts` | give it a reason string the app can show, and an eval case |

## Data model

`allowed_users` (the person, keyed by a uuid `id`) is the root. Per person: `preferences`, `blocks` with their `block_exercises`, the `schedules` the app reads (with `schedule_history`), `sessions` with `session_sets`, `session_notes`, `exercise_feedback`, `exercise_exclusions` and `schedule_swaps`. Shared and read-only to the app: `exercise_guidance`, `equipment_catalog`. Operational: `invites`, `invite_attempts`, `client_errors`, `_migrations`. Migrations are applied in order, one transaction each, starting from the baseline `000_schema_v1.sql`, and are expand-only, because the Netlify build migrates before the new frontend is live.

## This deployment's settings

`instance/spotter.config.json` holds what makes a deployment yours: the product name, the theme and the operator facts the privacy notice states. It is read at build time and injected as `__BRAND__` and `__OPERATOR__` ([instance/README.md](../instance/README.md)). The icon set is rendered from `instance/logo.svg`, or copied from `instance/icons/`, into the ignored `frontend/.generated/`. The template never tracks those files, so merging template updates does not conflict with it.

## Where to read next

| Question | Page |
|---|---|
| How do I run my own copy? | [self-hosting.md](self-hosting.md) |
| How does sign-in and enrollment work? | [auth.md](auth.md), [runbooks/people.md](runbooks/people.md) |
| What does RLS allow, table by table? | [rls.md](rls.md) |
| How are plans built and judged? | [coach.md](coach.md), [coach-quality.md](coach-quality.md) |
| What are the build, test and CI rules? | [toolchain.md](toolchain.md) |
| What do I do when something breaks? | [runbooks/README.md](runbooks/README.md) |

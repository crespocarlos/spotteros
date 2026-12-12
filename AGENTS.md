# SpotterOS — AGENTS.md

Personal fitness PWA with an AI workout generator. The product name is configurable (`instance/`). The coach generates training blocks (4 weeks by default, `COACH_BLOCK_WEEKS`) with Anthropic or an OpenAI-compatible provider; the frontend is a Preact PWA served by Netlify. This file is the working guide; long material lives in `docs/` ([architecture map](docs/architecture.md)).

## Stack

Vite, Preact, TypeScript, Tailwind CSS v4, `vite-plugin-pwa`. Biome at the root for every package (not ESLint or Prettier); `knip` for unused code. Supabase Auth (an email code, plus Google when `VITE_GOOGLE_CLIENT_ID` is set) and Postgres. The frontend talks to Supabase directly under row-level security, behind `frontend/src/supabase.ts`; the SQL functions `enrollment()` and `save_profile()` hold the rules. Node uses `pg`, tests PGlite. The `coach/` planner runs in a GitHub Action (`npm run coach:run`). Netlify serves a static build, production branch only, no functions. Workflows: [docs/runbooks/README.md](docs/runbooks/README.md). Actions are pinned by SHA.

## Commands

One `npm ci` at the root installs every package. `frontend` is the one npm workspace; `coach/`, `lib/`, `db/` and `scripts/` belong to the root package. Node 22.18+ runs the `.ts` files directly ([docs/toolchain.md](docs/toolchain.md)). Script names are in `package.json`.

```bash
# What the CI runs (SPOTTER_NO_DOTENV=1 so no env file is ever read)
npm test                            # test:node, test:ui, typecheck
npx biome ci .                      # lint and format check
npm run knip
VITE_SUPABASE_URL=https://x.supabase.co VITE_SUPABASE_ANON_KEY=x npm run build -w frontend && npm run check:budget   # placeholders unless .env.local has them: check:budget fails on a build without the Supabase client

npm run dev                         # Vite dev server (:5173)
npm run demo [-- --port <n>]        # the app signed in on the e2e fake Supabase, a fallback block and history (:5180); no env file, no network (frontend/demo/)
npm run check                       # biome check --write
npm run test:db|test:lib|test:scripts|test:coach|test:frontend|test:demo|test:ui     # one suite
npm run gen:types [-- --check]      # lib/db/types.ts from the migrated scratch database
npm run gen:exercise-ids [-- --check]  # rerun after editing data/exercises.json
npm run validate:exercises

# Database (these write: only against the database you mean to change; production needs --prod)
npm run migrate [-- --prod --yes]   # pending migrations (DATABASE_URL_DIRECT, else DATABASE_URL); prints host and plan; a non-local host needs --yes
node db/gen-equipment-migration.ts --next   # after editing data/equipment.json (or instance/equipment.json: writes into instance/migrations/)
node db/gen-guidance-migration.ts --next    # after editing a `guidance` in data/exercises.json (or instance/exercises.json: likewise)

# Coach (COACH_API_KEY + DATABASE_URL, or --fallback-only for no key; COACH_FALLBACK_ONLY=true for coach:run)
npm run coach:run -- --user <id|prefix|email> [--fallback-only] [--model <id>] [--dry-run]   # one person, due or not
npm run coach:run -- --all-expired [--dry-run]       # what the Action runs; --summary-file/--alert-file <path>
npm run coach:run -- --new-only [--dry-run]          # first blocks (onboarded in the last 3 hours, no block yet), or a block requested in the last 3 hours (the optional half-hourly Action)
npm run coach:generate -- --user <id|prefix|email> [--fallback-only] [--model <id>]   # prints a plan, writes nothing
npm run coach:generate -- --fallback-only --profile <eval profile>   # the plan coach:eval scores for that profile: no database, no key
npm run coach:generate -- --profile list                             # the eval profile names
npm run coach:eval                  # offline plan-quality eval, no key, no database
npm run coach:eval -- --judge [--yes-spend --max-usd 2]   # spends money: prints an estimate, runs only with --yes-spend and a key in the shell
npm run coach:eval -- --record [--yes-spend --max-usd <n>] [--case <name>]   # spends money, same guard (cap above the printed worst case): saves real answers to coach/evals/recorded/<provider>/<model>/, replayed by coach:eval

# Template setup and updates (docs/self-hosting.md)
npm run setup [-- --dry-run | --yes --name <n> [--migrate]] [--env local|production]  # first run: writes instance/spotter.config.json and the env file (asked when no flag; --yes: .env.local; never over an existing one), migrate after the host is confirmed (--yes: only with --migrate), then doctor; WRITES files
npm run doctor [-- --strict]        # the launch gate, read only: the build's instance checks, missing variables, and via `gh` the GitHub secrets, visibility and Issues; names, never values
npm run upstream:link [-- <github-url>]
npm run upgrade [-- --to <tag>|main] [--apply [--ack-required] | --bridge]   # default target: the latest release tag; a "Required action" in between needs --ack-required; records instance/template-version

# Operations
node scripts/admin/errors.ts list|summary [--days 7]  # read only, prints the host first
VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... node scripts/smoke.ts   # live check, never reads an env file
```

The Node CLIs (`db/migrate.ts`, the admin scripts, `coach:*`, `doctor`) load one env file of the repo root themselves (`loadLocalEnv`, `lib/env/load-env.ts`), from any directory: `.env.local` by default, `.env.production` only with `--prod` (removed from the arguments before the CLI parses them). Each prints the file it loaded on stderr. A plain `.env` stops them with a rename message. A variable already set in the shell wins. `SPOTTER_NO_DOTENV=1` skips every file. Tests never need a database or a key.

## Instance configuration

Deployment settings live in `instance/` ([instance/README.md](instance/README.md), [docs/customization-surface.md](docs/customization-surface.md)). Upstream tracks only the example config, the schema and the README.

The build and `npm run doctor` load the config only through `loadInstance` (`frontend/brand-config.ts`), which runs `parseBrand`, `parseTheme` (the contrast rules and the nearest passing colour) and `parseOperator`, so doctor accepts exactly what the build accepts. A new config section joins there.

- Brand: `parseBrand` in `frontend/brand-config.ts`, reached in the app as `brand` from `frontend/src/brand.ts`. Never write the product name as a literal in the app or e2e. Component tests use a fixed "Spotter" brand (`vitest.config.ts`) and may write it.
- Theme: `parseTheme` in `frontend/theme-config.ts` holds the contrast rules; the `theme-tokens` plugin in `vite.config.ts` rewrites token values in `src/index.css` with the parsed theme.
- Operator facts (who runs the app, model company, host, database company, mail provider, backups): `parseOperator` in `frontend/operator-config.ts`, reached in the app as `operator` from `frontend/src/operator.ts`. The privacy notice and the delete sheet state them from there: never write a company name or a backup promise as a literal in the notice. A printed fact that differs from `DEFAULT_OPERATOR`, or a build without `VITE_GOOGLE_CLIENT_ID` (its notice leaves Google out), enters the digest in `TERMS_VERSION` (`noticeDigest`, the one owner, over `printedFacts`/`factsDigest`; the build computes it in `vite.config.ts`), so a changed fact asks everyone again with nothing to set.
- Icons: `ensureIcons` in `scripts/icons.ts`, called by `vite.config.ts`, fills the ignored `frontend/.generated/public/` (Vite's public directory): the files of `instance/icons/` as they are when that folder exists, else the set rendered from `instance/logo.svg` (else the example). No icon is tracked, and a non-empty `frontend/public/` stops the build. A new static file needs another home.
- Node-run modules reached from `*.test.ts` import it with the `.ts` extension.

## Environment variables

The one table, with where each is set and whether it is required: [docs/self-hosting.md](docs/self-hosting.md#variables). A new variable joins that table, this block and `.env.example` (and `WORKFLOW_NEEDS` in `scripts/doctor.ts` when a workflow reads it).

```
COACH_API_KEY           # the model key, whatever the provider (also a GitHub Actions secret); the judge eval uses it too
COACH_FALLBACK_ONLY     # optional: 'true' is the no-key mode, coach:run plans with the deterministic planner (also a repository variable; doctor then asks for no key)
ENABLE_SCHEDULED        # repository variable: 'true' turns on the scheduled workflows; unset in a fresh fork
COACH_MODEL             # optional: model for coach:generate (default claude-sonnet-5-5; required with openai-compatible)
COACH_PROVIDER          # optional: `anthropic` (default) or `openai-compatible` (then COACH_BASE_URL and COACH_MODEL; docs/coach.md "Other providers")
COACH_BASE_URL          # required with openai-compatible: the server root before /chat/completions (repository variable)
COACH_PRICE_INPUT_PER_MTOK / COACH_PRICE_OUTPUT_PER_MTOK   # optional, both together, shell only: USD per million tokens for a model missing from `coach/model/prices.ts` (coach:eval --judge/--record)
COACH_MAX_USERS_PER_RUN   # optional: `coach:run --all-expired` and `--new-only` refuse to start above this many people (default 25; repository variable)
COACH_FIRST_BLOCK_RUN     # optional repository variable: 'true' adds the half-hourly `coach:run --new-only` schedule (about 1,320 Actions minutes a month; off by default)
COACH_BLOCK_WEEKS         # optional: weeks per block, 2 to 8 (default 4; the last week is the deload; repository variable)
COACH_TIME_BUDGET_MINUTES # optional: `coach:run` starts no one past this wall clock, the rest are deferred (10 to 28, default 25: capped below the step's 30-minute timeout; repository variable)
COACH_EFFORT            # optional: model thinking effort: low, medium (default), high, or off (env file only: the workflow does not pass it)
DATABASE_URL            # Supabase Postgres, transaction pooler (port 6543): admin scripts, coach CLIs, the Action
DATABASE_URL_DIRECT     # session-mode connection (port 5432) for `db/migrate.ts` (also run by the Netlify build). Use the session pooler URL (`aws-0-<region>.pooler.supabase.com:5432`, IPv4): `db.<ref>.supabase.co` is IPv6-only without the paid add-on
DATABASE_CA             # optional: a different CA to verify against (PEM, `\n` for a newline); the Supabase root is bundled (`lib/db/supabase-root-2021-ca.pem`; expiry in the yearly review of docs/runbooks/releases.md), other hosts use the system CAs
DATABASE_TLS            # optional: `no-verify` keeps TLS on but skips the certificate check, with a warning (a non-Supabase host with no public CA); any other value is refused
BACKUP_DATABASE_URL     # secret of backup.yml, in the GitHub environment `backup`: the session pooler URL, no `sslmode=`
BACKUP_AGE_PUBLIC_KEY   # secret of backup.yml: your age PUBLIC key (the private key stays offline)
BACKUP_RETENTION_DAYS   # optional GitHub variable (the environment `backup`'s wins over the repository's): days backup.yml keeps the backup (default 30); must equal operator.backups.retentionDays (doctor compares)
SPOTTER_NO_DOTENV       # shell: '1' makes the Node CLIs read no env file (CI sets it)
MIGRATIONS_DIR          # shell: `node db/migrate.ts` applies this folder alone
VITE_SUPABASE_URL       # frontend build (also the smoke script and smoke.yml secrets of that name)
VITE_SUPABASE_ANON_KEY  # frontend build: the public anon/publishable key
VITE_GOOGLE_CLIENT_ID   # optional, frontend build: unset, no Google button (the emailed code alone) and the notice leaves Google out (its terms version gets a digest)
VITE_SUPPORT_EMAIL      # LAUNCH-BLOCKING, frontend build: the address on the privacy page, behind "Email support" and on the crash screen (unset: no link, the build warns)
VITE_OTP_LENGTH         # LAUNCH-BLOCKING, frontend build: digits of the emailed code, must equal Supabase's Email OTP length (6 to 10; default 6)
```

Locally these live in `.env.local` (development) or `.env.production` (read with `--prod`); see `.env.example`. The Netlify production command is `npm ci && npm run build -w frontend && npm run migrate -- --yes`: a failed build never migrates, and Netlify publishes only after the whole command succeeds, so migrations still land before the new frontend goes live. Netlify needs `DATABASE_URL_DIRECT` (and optionally `DATABASE_CA`) for the migrate step, plus the `VITE_*` variables.

## Areas

- **Admin.** `#/admin`; `allowed_users.is_admin` is set only by `scripts/admin/admin.ts grant|revoke <person> [--yes]`. [docs/admin.md](docs/admin.md)
- **Enrollment.** A person must be in `allowed_users`: invite code (`scripts/admin/invite.ts`) or by hand (`scripts/admin/people.ts list|enroll|set-email|remove`). [docs/runbooks/people.md](docs/runbooks/people.md)
- **Authentication.** [docs/auth.md](docs/auth.md), [docs/runbooks/supabase-cutover.md](docs/runbooks/supabase-cutover.md)
- **Row-level security.** `db/tests/inventory-lib.ts` (`EXPECTED`) is the contract, enforced by `npm run test:db`. [docs/rls.md](docs/rls.md)
- **Coach and exercise bank.** [docs/coach.md](docs/coach.md), [docs/coach-quality.md](docs/coach-quality.md)
- **Exercise options.** A swap is a `schedule_swaps` row applied on read; the saved schedule is never edited. [docs/ux/exercise-options.md](docs/ux/exercise-options.md)
- **Exercise guidance.** [docs/guidance.md](docs/guidance.md), [docs/guidance-review.md](docs/guidance-review.md)
- **Security, privacy, headers.** A new origin the app talks to goes into the `netlify.toml` CSP AND `lib/headers.test.ts`. Everyone accepts `TERMS_VERSION`. [docs/runbooks/csp.md](docs/runbooks/csp.md), [docs/runbooks/security.md](docs/runbooks/security.md), [docs/privacy-review.md](docs/privacy-review.md), [SECURITY.md](SECURITY.md)
- **Phone browser tests.** [docs/e2e.md](docs/e2e.md)
- **Automation and operations.** `generate-workout.yml` runs `coach:run --all-expired` daily, and `coach:run --new-only` every 30 minutes when `COACH_FIRST_BLOCK_RUN=true`. [docs/runbooks/README.md](docs/runbooks/README.md), [launch](docs/runbooks/launch.md), [model-down](docs/runbooks/model-down.md), [migrations](docs/runbooks/migrations.md), [restore](docs/runbooks/restore.md), [releases](docs/runbooks/releases.md)

## Invariants

- `data/exercises.json` and `data/equipment.json`, with a deployment's overlays `instance/exercises.json` and `instance/equipment.json`, are the source of truth for the coach, the validator, the guidance and equipment tables and the first-run form. An overlay adds entries, or overrides fields of a template entry by id (exercises) or key (equipment); the allowed fields are listed in [instance/README.md](instance/README.md#your-own-exercises-and-equipment).
  - A deployment in another language reads the template's translation (`data/i18n/<language>/`) between the template and its overlay ([docs/i18n.md](docs/i18n.md#the-catalogue)).
  - Runtime and script code reads them only through `lib/catalog/load.ts` (`loadBank`, `loadEquipment`). Coach code reads the bank through `coach/bank.ts` `loadBank`, which validates it (`loadValidBank`); so does the build.
  - Pass `null` for anything the template ships: generated files (`exercise-ids.json`), the `db/migrations/` syncs, snapshots. Keep the merged default for what serves the deployment.
  - The exceptions: tests that check template facts may import the template files, and `constants/equipment.ts` imports `data/equipment.json`, which the `instance-equipment` plugin in `vite.config.ts` replaces with the merged list at build time.
  - With an overlay, the gen scripts write their syncs into `instance/migrations/`. `npm run migrate` refuses while one is still to write (`db/catalog-sync.ts`), so the deploy fails before publishing; `npm run doctor` warns ([docs/runbooks/migrations.md](docs/runbooks/migrations.md#your-own-migrations)).
- `data/coach-bands.json` is read by `coach/config.ts` and the Progress charts (`frontend/src/stats/bands.test.ts` keeps them equal).
- Migrations: never edit an applied one; every one is expand-only. `000_schema_v1.sql` is the baseline that replaced `001` to `018` (`REPLACED_BY_BASELINE` in `db/migrate.ts`); new files start at `019`. `allowed_users.id` (uuid) is the identity every CLI, log and alert uses (`lib/identity/resolve.ts`).
- `frontend/src/App.tsx` stays at most 300 lines: it composes hooks and screens.
- `frontend/src/nav.ts` is the only `popstate`/`hashchange` listener.
- `frontend/src/sheets.ts` holds the one open sheet. Slots are the total map `SLOTS satisfies { [K in SheetId]: Slot<K> }` in `components/sheetSlots.tsx`.
- `logger.error` also reports through `clientOps.ts` (`report_error`).
- Every `ui/` component has a test. Charts are hand-built SVG, no chart library, each `role="img"` with `<title>`/`<desc>`.
- Blocked and error screens are built on `StatusScreen`: one next step and an "Email support" `mailto:` from `utils/support.ts`.
- `constants/copy.ts`: `TERMS_VERSION` is `TEMPLATE_TERMS_VERSION` (`YYYY-MM`), plus `.<8 hex>` (`noticeDigest`) when the build's printed operator facts differ from the defaults or the build has no `VITE_GOOGLE_CLIENT_ID`. `accept_terms` stores either form and refuses only an earlier month; the gate asks through `termsOutdated`. A changed notice wording or `DEFAULT_OPERATOR` fact needs a `TEMPLATE_TERMS_VERSION` bump (`termsText.test.tsx` asks for it or a new hash); a new defaulted operator key needs nothing. `DELETION_RETENTION` (`frontend/src/operator.ts`) is the one backup sentence, in the notice and the delete sheet; it promises the owner's backup only when `operator.backups.enabled`.
- The YouTube embed is `youtube-nocookie.com`, tap to play; `utils/youtube.ts` accepts only https YouTube hosts.
- `exerciseApi.ts` reaches tables through `data.query`, `accountApi.ts` through `data.rpc`. `utils/applySwaps.ts` runs in the entry.
- `release.ts`, `purge.ts`, `admin.ts grant|revoke` and `people.ts set-email|remove` are a dry run unless `--yes`; they print the database host first.

## Conventions

### Frontend

- **Preact, not React**: import from `preact` and `preact/hooks`.
- User-facing text lives in `frontend/src/i18n/en/`. Enforced in `.tsx`: no text between JSX tags (Biome `noJsxLiterals`) and none in `aria-label`, `placeholder`, `title`, `alt` or `label` (`i18n/jsxText.test.ts`); `.ts` files keep to it by convention. Lists through `formatList`, numbers through `formatNumber` (`i18n/format.ts`). [docs/i18n.md](docs/i18n.md)
- Five area files per language, by area (`app`, `session`, `progress`, `onboarding`, `account`); each non-English one ends with `export type Parity = ParityCheck<typeof en, typeof self>` (`i18n/types.ts`), so `tsc` reports drift from English in that file.
- No `any` (`noExplicitAny: error`). Unused variables and imports are errors.
- 2-space indent, LF. `frontend/`: width 100, no semicolons. `coach/`, `lib/`, `db/`, `scripts/`: width 200, semicolons.
- **No bare `catch {}`.** Route a swallowed error through `logger.warn` (expected) or `logger.error` (a defect: also reported).
- Days come from `stats/localDay` (`localToday`, `localDay`), which use the stored time zone, never `Date` getters. Every date is LOCAL (`utils/dates.ts`).
- **Bundle budget.** New code goes in the entry with static imports. A lazy chunk (`lazyComponent` or a dynamic `import()`) is kept only for a large screen most people rarely open (`StatsBody`, `OnboardingForm`, `ImportHistory`, `ExerciseOptionsSheet`, `AdminPage`, the `exercise-ids` map) or the optional Google sign-in. Every built script and stylesheet is precached, so every screen works offline. Run `npm run check:budget` after any change, on a build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set (placeholders do): it limits the entry and its static imports (gzip) and the precache total, fails when a built file is not precached, and refuses a build without the Supabase client ([docs/toolchain.md](docs/toolchain.md#budget)).

Data and state:

- Every read and write goes through `frontend/src/data.ts`. Components never call Supabase or `fetch`. Each call returns `{ ok, data } | { ok: false, error }` with a `kind` from one error mapper.
- Route every failure through `handleFailure` (`hooks/useAppData.ts`, acting on the pure `failureAction`): `signed_out` signs out and keeps progress; `auth_unavailable` keeps the session and offers a retry; `not_enrolled`, `email_not_verified`, `account_conflict`, `removed` show their screen; `offline` keeps what is on the device.
- `logSession` is one `log_session` call carrying a client id: a retry reuses it. The workout holds one `client_id` (in the `::active` record) that every save, Retry and reload reuses.
- `data.ts` never imports `auth.ts`, so it runs under Node in `data.test.ts` with a stub client.
- `storageKey` (`hooks/useAppData.ts`) derives from `schedule.title`: localStorage keys change with each block. Sub-keys `::active`, `::rest`, `::sets`. A block change under a running workout ends it and removes them. A finished workout is cleared from the device only after the insert succeeds.
- Read and write stored state only through `utils/storage.ts`. Components never touch `localStorage`.
- Guidance and equipment: edit the data file, then generate the migration (see Commands). `npm run test:db` and `test:lib` fail when the tables differ.

UI:

- Tokens live in `@theme` in `frontend/src/index.css`. Use them and the `ui/` components, never raw palette colours or a background literal (`theme.test.ts` fails otherwise). Charts name tokens through `charts/palette.ts`.
- Interactive targets are at least 44 px (`min-h-11`). `text-caption` is 12 px minimum.
- Motion: animate only `transform` and `opacity`, with the duration and easing tokens. `prefers-reduced-motion` zeroes durations.
- Forms use `ui/Select`, `Field` and `FormSection` with the spacing tokens, never hand-written margins.
- One term per concept (block, workout, exercise, set), no vendor name on screen: [docs/ux/glossary.md](docs/ux/glossary.md).
- Three tabs (Today, Plan, Progress) on hash routes; a tab change `replaceState`s, so tabs never add a Back step. Anything that owns a history entry (a sheet, the workout) goes through `nav.ts` and learns of Back with `onPopped`. Routes and tap counts: [docs/ux/information-architecture.md](docs/ux/information-architecture.md).
- Workout card (focus mode, swipe, set confirmation): [docs/ux/card-variants.md](docs/ux/card-variants.md). Drag constants are in `utils/gesture.ts`.
- Every statistic is a pure function in `stats/`. Never count what the plan lists as done: use `exercise_end_at`/`exercises_done`.

Tests:

- `*.test.tsx` runs under Vitest (`test:ui`); `*.test.ts` runs under Node (`test:frontend`), so `data.ts` and `supabase.ts` stay free of browser-only imports.

### Node and tests

- **Node code is ESM TypeScript**: `.ts` import specifiers, `import type`, no `enum` or parameter properties, JSON imports with `with { type: 'json' }`, no `any`, a `!` needs a comment. Nothing in `lib/` depends on `db/` or PGlite except tests.
- **One door to the database:** `createDb(url)` from `lib/db/client.ts` (one per process) returns `{ query, tx }`.
  - One `pg.Pool`, `max: 1`. TLS unless the host is local, always verified (`DATABASE_CA`, else the bundled Supabase root for a Supabase host, else the system CAs) unless `DATABASE_TLS=no-verify`. A URL's own `sslmode=`/`ssl=` is removed when it asks for TLS and refused when it would weaken it (`stripTlsParams`).
  - A read on a connection the pooler closed is retried once; a write never is.
  - Use `$1` placeholders. Inside `tx(fn)` use the `client` it gives you, not `db.query`.
  - `bigint` and `numeric` arrive as strings: cast with `::int` or `Number(...)`.
  - A `uuid` column rejects a non-UUID with `22P02`.
- **Row-level security:** a new table needs `enable row level security` in its migration. If the app touches it, it also needs a grant, a policy and a line in `EXPECTED` of `db/tests/inventory-lib.ts`. Scripts connect as the owner.
- **Tests:** `makeScratchDb()` (`db/testing/scratch.ts`) builds an in-process Postgres with the real migration runner. `asUser(db, id, fn)` runs under the `authenticated` role with JWT claims. To test a CLI, expose the scratch database with `serveScratchDb(db)` and start the child with an asynchronous `spawn` (`spawnSync` deadlocks). Tests sit beside the code.
- **Logging kinds:** `weight_reps`, `reps` (bodyweight) or `time` (a hold), derived by `lib/logging/kind.ts`, written as `logging` by `coach/run/schedule.ts`, derived for older blocks by `effectiveKind` in `frontend/src/utils/setEntries.ts`. A set row has `weight_kg` (0 for bodyweight and holds), nullable `reps` and `seconds`. Strength charts count only weight and reps sets above 0 kg.
- **Data format:** dates and timestamps are `TEXT` (`YYYY-MM-DD`, UTC). JSON stays `TEXT` with a `::jsonb` check. Ids are `bigint generated always as identity`. Every `user_id` is `uuid`. Schedules are JSON in `schedules.content` (shape in `frontend/src/types.ts`), stamped with `schema_version` (`lib/schedule/version.ts`; when to bump it: [docs/compatibility.md](docs/compatibility.md)).
- **Migrations:** `db/migrations/NNN_description.sql`, applied in filename order, each in one transaction, tracked in `_migrations`.
  - A schema change is a new file; never edit an applied one.
  - **Baseline:** `000_schema_v1.sql` holds the schema of the 18 files it replaced. A database that applied all of them gets its `_migrations` row without running it; one with only some is refused ([docs/runbooks/migrations.md](docs/runbooks/migrations.md)). The gen scripts never reuse `001` to `018`.
  - **Expand-only:** a migration may not `DROP`, `RENAME`, change a column type or add `NOT NULL` without a default unless it carries `-- approved-destructive: <reason>` (`db/tests/expand-only.test.ts`), because the build migrates before the frontend deploys.
  - `npm run gen:types` regenerates `lib/db/types.ts` after a schema change.
  - **A deployment's own migration** goes in `instance/migrations/NNN_description.sql`, never `db/migrations/`: applied after every template one, recorded as `instance/NNN_...` (`db/migration-files.ts`). The runner refuses two files with one number in a folder, or a `.sql` not named `NNN_description.sql`, before applying anything; `npm run upgrade` runs the same checks on the post-merge folder. Its grants, policies and functions go in `instance/rls-expected.json` (add-only: never a template table or function), not `EXPECTED`. `migrate()` and `makeScratchDb` apply instance migrations only with `instanceDir`: `main()` passes it, the inventory, expand-only, smoke, guidance and profile tests opt in (the last two compare the tables with the merged catalog), so the template's other tests and `gen:types` stay template-only.
  - `MIGRATIONS_DIR=<dir> node db/migrate.ts` applies another directory alone (no instance migrations).
  - `preferences_json` is kept for rollback and no longer written or read.

# SpotterOS — AGENTS.md

Personal fitness PWA with an AI workout generator. The product name is configurable (`instance/`). The coach generates training blocks (4 weeks by default, `COACH_BLOCK_WEEKS`), with Anthropic by default or an OpenAI-compatible provider; the frontend is a Preact PWA served by Netlify. This file is the working guide. Long material lives in `docs/`, linked from "Areas".

## Stack

| Layer | Technology |
|---|---|
| Frontend | Vite + **Preact** + TypeScript + Tailwind CSS v4 |
| Linter/Formatter | **Biome** at the root for every package (not ESLint/Prettier); `knip` for unused code |
| PWA | `vite-plugin-pwa` + Workbox |
| Auth | Supabase Auth (Google or an email code) |
| Data access | The frontend talks to Supabase directly under row-level security (`@supabase/auth-js` and `@supabase/postgrest-js` behind `frontend/src/supabase.ts`). The SQL functions `enrollment()` and `save_profile()` hold the rules |
| Database | Postgres on Supabase (`pg` in Node, `psycopg` in the Python admin scripts); PGlite (in-process Postgres) in tests |
| AI | The `coach/` TypeScript planner, run by `npm run coach:run` in the GitHub Action (Node 22). Model provider seam: Anthropic by default, `COACH_PROVIDER=openai-compatible` supported (docs/coach.md "Other providers") |
| Deployment | Netlify, production branch only (static build, no Netlify functions) |
| CI | `ci.yml` (four parallel jobs: test, typecheck-lint, build and budget, ui), `generate-workout.yml`, `videos.yml`, `smoke.yml`, `backup.yml`, `migrate.yml` (manual); table in [docs/runbooks/README.md](docs/runbooks/README.md). Actions pinned by SHA; Dependabot |
| Data | `data/exercises.json` (exercise bank), `data/equipment.json`. Legacy history is not in the repo: `backfill:blocks --dir <folder>` imports it from any folder. The owner's original files are in the private downstream under the tag `archive/data-users-final` |

## Key commands

One `npm ci` at the root installs every package. There is one npm workspace, `frontend`; `coach/`, `lib/`, `db/` and `scripts/` belong to the root package. Node **22.18+** is required (`.nvmrc`, `engine-strict`); it runs the `.ts` files directly. Details: [docs/toolchain.md](docs/toolchain.md).

```bash
# Everything the CI runs (sets CEBOLA_NO_DOTENV=1 so a .env is never read)
npm test                            # test:node, test:ui, typecheck
npx biome ci .                      # lint and format check, every package
npm run knip                        # unused files, exports and dependencies
npm run build -w frontend && npm run check:budget   # build, then fail above 90 kB initial JS (gzip) or 400 KiB precache

# Frontend
npm run dev                         # Vite dev server (:5173)
npm run check                       # biome check --write (lint, format, fix)

# One suite
npm run test:node                   # check:suites, gen:types --check, gen:exercise-ids --check, test:db, test:lib, test:scripts, test:coach, test:frontend
npm run test:db                     # RLS, grants, policies, the SQL functions (PGlite + a stub of Supabase's auth schema)
npm run test:lib                    # lib/: database client, load-env, rowToProfile, equipment sync
npm run test:scripts                # scripts/: exercise bank, budget, claim-null-sessions, the admin CLIs
npm run test:coach                  # coach/
npm run test:frontend               # frontend data module (stub client), Supabase client, data clearing
npm run test:ui                     # Vitest + happy-dom component tests
npm run typecheck                   # tsc over lib/db/scripts, coach, frontend app and node configs
npm run check:suites                # fails when a test glob matches no file
npm run gen:types [-- --check]      # lib/db/types.ts from the migrated scratch database
npm run gen:exercise-ids [-- --check]  # frontend/src/generated/exercise-ids.json; rerun after editing data/exercises.json
npm run validate:exercises          # exercise bank validator (also guidance rules)
npm run check:videos                # asks YouTube's oEmbed about every verified video (weekly workflow; needs the network)

# Database (these write: only against the database you mean to change; the repo .env is production)
npm run migrate                     # = node db/migrate.ts: pending migrations (idempotent; DATABASE_URL_DIRECT, else DATABASE_URL)
node db/gen-equipment-migration.ts --next   # after editing data/equipment.json: write the next migration for equipment_catalog
node db/gen-guidance-migration.ts --next    # after editing a `guidance` in data/exercises.json: write the next migration (nothing when equal)

# Coach (COACH_API_KEY + DATABASE_URL, or --fallback-only for no key)
npm run coach:run -- --user <id|prefix|email> [--fallback-only] [--model <id>] [--dry-run]   # save a block for one person, due or not
npm run coach:run -- --all-expired [--dry-run]       # everyone whose schedule expired or ends tomorrow (what the Action runs); --summary-file/--alert-file <path> write the summary and alert JSON
npm run coach:generate -- --user <id|prefix|email> [--fallback-only] [--model <id>]   # dry run: prints a plan, writes nothing
npm run coach:eval                  # offline plan-quality eval -> coach/evals/report.md (no key, no database)
npm run coach:eval -- --judge [--yes-spend --max-usd 2]   # OPT-IN, spends money: prints an estimate; runs only with --yes-spend and a key in the shell
npm run backfill:blocks -- --user <id|prefix|email> --dir <folder> [--dry-run] # import a legacy history folder into the blocks tables

# Setup and updates from the template (docs/self-hosting.md)
npm run doctor                      # read only: Node, instance config, needed variables, template remote (names, never values); --strict fails on warnings
npm run upstream:link [-- <github-url>]   # adds the git remote `upstream`
npm run upgrade [-- --apply | --bridge]   # preview template changes; --apply merges them (git rerere on); --bridge once for a repository with no shared history

# Operations
node scripts/admin/errors.ts list|summary [--days 7]  # the app's error reports; read only, prints the host first
VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... node scripts/smoke.ts   # live check: anon refused everywhere, JWKS has a key (never reads .env)
```

The Node CLIs (`db/migrate.ts`, the admin scripts, `coach:*`, `backfill:blocks`) load the repo's `.env` themselves, so running one from any directory acts on the database named there. A variable already set in the shell wins. `CEBOLA_NO_DOTENV=1` skips the file. Tests never need a database or a key.

## Instance configuration

The deployment's own settings live in `instance/`. `spotter.config.json` is this deployment's file; upstream tracks only `spotter.config.example.json`, the schema and the README. Details: [instance/README.md](instance/README.md), [docs/self-hosting.md](docs/self-hosting.md).

- **Brand:** `brand.name` and `brand.shortName`, read at build time by `frontend/brand-config.ts` (`loadBrand`) and reached in the app as `brand` from `frontend/src/brand.ts`.
- **Theme (optional):** `mode` (`dark`|`light`), `accent`, `appBg`, loaded by `loadTheme` in `frontend/theme-config.ts`. `mode: "light"` swaps the tokens for `LIGHT_TOKENS` (`frontend/src/lightTheme.test.ts`). The `theme-tokens` plugin in `vite.config.ts` rewrites token values in `src/index.css` at build time and checks contrast floors.
- Never write the product name as a literal in the app or e2e: use `brand`. Component tests use a fixed "Spotter" brand (`vitest.config.ts`) and may write that literal.
- Node-run modules reached from `*.test.ts` import it with the `.ts` extension.

## Environment variables

```
COACH_API_KEY           # the model key, whatever the provider: coach:run and coach:generate (also a GitHub Actions secret); the judge eval uses the same provider and key
ENABLE_SCHEDULED        # repository variable: 'true' turns on the scheduled workflows (coach run, smoke, backup, video check); unset in a fresh fork
COACH_MODEL             # optional: model for coach:generate (default claude-sonnet-5-5; required with COACH_PROVIDER=openai-compatible)
COACH_PROVIDER          # optional: `anthropic` (default) or `openai-compatible` (then COACH_BASE_URL and COACH_MODEL too; docs/coach.md "Other providers"; `coach/model/provider.ts`)
COACH_PRICE_INPUT_PER_MTOK / COACH_PRICE_OUTPUT_PER_MTOK   # optional: USD per million tokens, both together, to price a model that is not in `coach/model/prices.ts` (the judge eval refuses an unpriced model); a listed model keeps its listed price
COACH_MAX_USERS_PER_RUN   # optional: `coach:run --all-expired` refuses to start above this many people (default 25; GitHub repository variable for the Action)
COACH_BLOCK_WEEKS         # optional: weeks per training block, 2 to 8 (default 4; the last week is the deload; the app reads the length from the schedule's dates; GitHub repository variable for the Action)
COACH_EFFORT            # optional: thinking effort of the model call: low, medium (default), high, or off (send none)
DATABASE_URL            # Postgres on Supabase, the transaction pooler (port 6543): Python and Node admin scripts, coach CLIs, the monthly Action
DATABASE_URL_DIRECT     # a session-mode connection (port 5432) for `db/migrate.ts` (also run by the Netlify build). Use the session pooler URL (`aws-0-<region>.pooler.supabase.com:5432`, IPv4): the `db.<ref>.supabase.co` host is IPv6-only without Supabase's paid add-on
DATABASE_CA             # optional: the PEM of the Supabase CA; set, every non-local connection verifies the certificate. `\n` stands for a newline. Unset or empty: TLS on, certificate not checked, one warning logged (also an optional repository secret for the Action)
BACKUP_DATABASE_URL     # secret of backup.yml, in the GitHub environment `backup` (main only, no reviewers): the session pooler URL, no `sslmode=`; BACKUP_AGE_PUBLIC_KEY: the owner's age PUBLIC key (the private key stays offline)
VITE_SUPABASE_URL       # frontend build: the project URL (also the smoke script and smoke.yml: secrets of that name)
VITE_SUPABASE_ANON_KEY  # frontend build: the project's public anon/publishable key
VITE_GOOGLE_CLIENT_ID   # frontend build: the Google OAuth client ID
VITE_SUPPORT_EMAIL      # LAUNCH-BLOCKING, frontend build: the address on the privacy page, behind "Email support" and on the crash screen (unset: no link and the production build warns)
VITE_OTP_LENGTH         # LAUNCH-BLOCKING, frontend build: digits in the emailed sign-in code, must equal Supabase's Email OTP length (6 to 10; default 6, an invalid value is ignored)
```

The Netlify production command is `npm ci && npm run migrate && npm run build -w frontend` (Node 22). Netlify needs only `DATABASE_URL_DIRECT` (and optionally `DATABASE_CA`) for the build's migrate step, plus the three `VITE_*` variables.

## Areas

- **Admin.** In-app admin at `#/admin`. `allowed_users.is_admin` is set only by `node scripts/admin/admin.ts grant|revoke <person> [--yes]`. The `admin_*` functions check it themselves (`require_admin()`). [docs/admin.md](docs/admin.md).
- **Enrollment.** A person must be in `allowed_users`: invite code (`node scripts/admin/invite.ts create|list|revoke`, `redeem_invite`) or by hand (`python3 scripts/admin/enroll_user.py enroll|remove|set-email`). `release.ts` and `purge.ts` (dry run unless `--yes`, print the database host first) handle a stuck account or deletion. `enrollment()` returns `needs_preferences`, `preferences_holding`, `active`, `removed`, `unknown`. [docs/runbooks/enrollment.md](docs/runbooks/enrollment.md).
- **Authentication.** Google or an email code gives a Supabase token; `enrollment()` binds by email only for a confirmed address. [docs/auth.md](docs/auth.md), [docs/runbooks/supabase-cutover.md](docs/runbooks/supabase-cutover.md).
- **Row-level security.** RLS on every table; policies only for `authenticated`; `anon` holds nothing; every `SECURITY DEFINER` function fixes `search_path = ''`. `db/tests/inventory-lib.ts` (`EXPECTED`) is the contract, enforced by `npm run test:db`. [docs/rls.md](docs/rls.md).
- **Coach and exercise bank.** `coach/` builds a skeleton, picks exercises (deterministic fallback or the model) and saves a block in one transaction; the Action runs it daily. [docs/coach.md](docs/coach.md), [docs/coach-quality.md](docs/coach-quality.md).
- **Exercise options.** Each schedule exercise carries `day_index`, `slot_index` and up to four stored `swapOptions` (`MAX_SWAP_OPTIONS` in `coach/config.ts`). A swap is a `schedule_swaps` row applied on read; the saved schedule is never edited. [docs/ux/exercise-options.md](docs/ux/exercise-options.md).
- **Exercise guidance.** Every main and secondary exercise has a `guidance` object in the bank, `status: "draft"` until reviewed; a generated migration mirrors it into `exercise_guidance`. [docs/guidance.md](docs/guidance.md), [docs/guidance-review.md](docs/guidance-review.md).
- **Security, privacy, headers.** `netlify.toml` `[[headers]]` sends the CSP, HSTS and other policies. `lib/headers.test.ts` parses it: a new origin the app talks to goes into the policy AND that test (the project value is the Supabase origin in `connect-src`). The privacy notice is `frontend/src/content/privacy.ts` (a draft: [docs/privacy-review.md](docs/privacy-review.md)); everyone accepts `TERMS_VERSION` (`accept_terms`); Settings offers `export_my_data` and `delete_my_account`. [docs/runbooks/csp.md](docs/runbooks/csp.md), [docs/runbooks/security.md](docs/runbooks/security.md), [SECURITY.md](SECURITY.md).
- **Phone browser tests.** `e2e/` drives a production build in WebKit and Chromium at 375, 390, 412 and 360 px against a fake Supabase (no `.env`, no network). [docs/e2e.md](docs/e2e.md).
- **Turso to Postgres.** One-off cutover, history only; the copy script is deleted. [docs/runbooks/turso-cutover.md](docs/runbooks/turso-cutover.md).
- **Monthly automation.** `generate-workout.yml` runs daily at 08:00 UTC (timeout 30 min): `npm run coach:run -- --all-expired`. Secrets: `COACH_API_KEY`, `DATABASE_URL`, optional `DATABASE_CA`. It has `issues: write` for the one `coach-run` issue (`coach/run/alerts.ts`; people by 8-hex short id only, `lib/identity/resolve.ts`; only a full run edits or closes it). Manual run: `dry_run`, `user` (an id or its first 8 hex characters), `enrich_only` (adds slot indexes, ids and swap options to live schedules that lack them; no model call; exits 1 when one could not be enriched). Alerts: [docs/runbooks/model-down.md](docs/runbooks/model-down.md).
- **Operations.** `migrate.yml` runs migrations by hand ([docs/runbooks/migrations.md](docs/runbooks/migrations.md): expand, deploy, contract later). `backup.yml` weekly `pg_dump | age`, 30-day artifact ([docs/runbooks/restore.md](docs/runbooks/restore.md), drill not yet done). `smoke.yml` daily. App errors go to `report_error` (`scripts/admin/errors.ts`). Time zones: `preferences.timezone`, `set_timezone`, `coach/dates.ts` `todayIn`. Owner checklist: [docs/runbooks/launch.md](docs/runbooks/launch.md). Runbooks: [docs/runbooks/README.md](docs/runbooks/README.md). Releases: [docs/runbooks/releases.md](docs/runbooks/releases.md).

## Project structure

```
.github/        workflows, dependabot.yml
.husky/         pre-commit: lint-staged (Biome on staged files, every package)
coach/          training planner; tests beside their module; every number lives in config.ts
  plan/         skeleton, split, volume, time, phase, adapt
  select/       candidates, repair, fallback, rebalance, validate-plan, swapOptions
  history/      ledger, facts, sets, legacy, due, choices
  model/        llm, prompt, schema, generate, prices; prompts/system.md
  run/          run, batch, persist, schedule, alerts
  integration/  cross-module tests
  cli/          run.ts, generate.ts, backfill-blocks.ts
  fixtures/     frozen legacy and model fixtures; prompt/ snapshots (UPDATE_SNAPSHOTS=1 accepts a change)
  evals/        plan-quality eval (docs/coach-quality.md)
data/           exercises.json (the bank), coach-bands.json, equipment.json
db/             migrate.ts, migrations/, gen-*-migration.ts, testing/ (PGlite scratch db, auth stub), tests/
docs/           architecture.md is the map; ux/ and runbooks/ have their own indexes; drafts/ is ignored
e2e/            phone browser tests
frontend/       Vite + Preact app (package "frontend"); src/ holds the app
instance/       this deployment's settings
lib/            shared Node modules, tests beside them (db/, env/, profile/, identity/, logging/)
scripts/        admin/ (operator CLIs, Python and TS), exercises/ (bank validator), customize, icons, smoke, budget and suite checks
```

Invariants behind the map:

- `data/exercises.json` is the source of truth for the coach, the guidance table and the generated ids. `data/coach-bands.json` is read by `coach/config.ts` AND the Progress charts; `frontend/src/stats/bands.test.ts` keeps them equal. `data/equipment.json` mirrors `frontend/src/constants/equipment.ts`.
- Migrations: never edit an applied one; expand-only from `005`. Latest is `016` (`allowed_users.is_admin`, `admin_actions`, the `admin_*` functions). `014` gave `allowed_users.id` (uuid), the identity every CLI, log and alert uses (`lib/identity/resolve.ts` `resolveUser`/`shortId`); `015` dropped the slug columns.
- `frontend/src/App.tsx` stays at most 300 lines: it composes hooks and screens.
- `frontend/src/nav.ts` is the only `popstate`/`hashchange` listener.
- `frontend/src/sheets.ts` holds the one open sheet (`openSheet(id, props)`). Slots are the total map `SLOTS satisfies { [K in SheetId]: Slot<K> }` in `components/sheetSlots.tsx`; a missing slot is a type error.
- `logger.error` also reports through the lazy `clientOps.ts` (`report_error`, `syncTimezone`).
- Every `ui/` component has a test. Charts are hand-built SVG, no chart library, each `role="img"` with `<title>`/`<desc>`.
- Blocked and error screens (`screens/`) are built on `StatusScreen`: one next step and an "Email support" `mailto:` from `utils/support.ts` (left out when `VITE_SUPPORT_EMAIL` is unset).
- `constants/copy.ts`: `TERMS_VERSION` is `YYYY-MM`; `DELETION_RETENTION` is the one backup sentence, tested against the notice, the delete sheet and docs/privacy-review.md.
- The YouTube embed is `youtube-nocookie.com`, tap to play; `utils/youtube.ts` accepts only https YouTube hosts, no `_self` navigation.
- `exerciseApi.ts` reaches tables through `data.query`, `accountApi.ts` through `data.rpc`; both are lazy chunks listed in `frontend/lazy-chunks.json`. `utils/applySwaps.ts` runs in the entry.
- Dev-only tools: `npm run customize` (a page on 127.0.0.1, token and Host checked, edits `instance/spotter.config.json`, `instance/logo.svg` and the icons through `parseBrand`, `parseTheme`, `checkLogo`) and `npm run icons` (icons and favicon.ico from `instance/logo.svg`, else `logo.example.svg`).
- `release.ts` and `purge.ts` (and `admin.ts` grant|revoke) are a dry run unless `--yes`; they print the database host first.

## Conventions

### Frontend (TypeScript / Preact)

Language and style:

- **Preact, not React**: import from `preact` and `preact/hooks`, never from `react`.
- No `any` (Biome `noExplicitAny: error`). Unused variables and imports are errors.
- 2-space indent, LF. `frontend/`: width 100, no semicolons. `coach/`, `lib/`, `db/`, `scripts/`: width 200, semicolons (see `docs/toolchain.md`).
- **No bare `catch {}`.** A swallowed error goes through `logger.warn` (expected, once per scope) or `logger.error` (a defect: also reported).
- Days come from `stats/localDay` (`localToday`, `localDay`), which use the stored time zone, never `Date` getters. Every date is LOCAL (`utils/dates.ts`).
- **The entry is at its budget** (precache within hundreds of bytes of 400 KiB). New code goes in a lazy chunk named in `frontend/lazy-chunks.json`. Run `npm run check:budget` after any change.

Data and state:

- Every read and write goes through `frontend/src/data.ts`: `loadEnrollment`, `loadProfile`, `saveProfile`, `loadSchedule`, `loadSessions`, `logSession`, `loadLastSets`, `loadSets`, `rateSession`. Components never call Supabase or `fetch`.
  - `loadSchedule` also reads the block's open `schedule_swaps` and applies them with `applySwaps`; the merged schedule is cached.
  - `logSession` is one `log_session` call carrying a client id, so a retry must reuse the `client_id`.
- Each call returns `{ ok, data } | { ok: false, error }` with a `kind` from one error mapper.
- Route every failure through `handleFailure` (in `hooks/useAppData.ts`, which acts on the pure `failureAction` in `hooks/failureAction.ts`):
  - `signed_out`: signs out, keeps progress.
  - `auth_unavailable`: keeps the session, offers a retry.
  - `not_enrolled`, `email_not_verified`, `account_conflict`, `removed`: show their screen.
  - `offline`: keeps what is on the device.
- `data.ts` refreshes the session once on a rejected token and never imports `auth.ts`, so it runs under Node in `data.test.ts` with a stub client.
- `storageKey` (from `hooks/useAppData.ts`) is derived from the fetched `schedule.title`: localStorage keys change with each new training block. Sub-keys:
  - `<key>::active`: the workout in progress (`utils/activeWorkout.ts`).
  - `<key>::rest`: the running rest (`hooks/useRest.ts`).
  - A block change under a running workout ends it and removes both.
  - A finished workout is cleared from the device only after the insert has succeeded.
- Read and write stored state only through `utils/storage.ts` (`readJson(key, guard)`, `writeJson`, `removeKey`: guarded, one `console.warn` per failing key). Components never touch `localStorage`. The owner marker and the Supabase session keys belong to `userData.ts` and `auth.ts`.
- Guidance: `data/exercises.json` is the source and `exercise_guidance` must equal it (`npm run test:db` fails otherwise). Edit, validate, then `node db/gen-guidance-migration.ts --next`.
- Equipment: `data/equipment.json` is the source and `frontend/src/constants/equipment.ts` must equal it (`npm run test:lib` fails otherwise). Adding items needs a migration: `node db/gen-equipment-migration.ts --next`.

Design tokens:

- Tokens live in `@theme` in `frontend/src/index.css`:
  - Colour: `bg-app-bg`, `surface`, `surface-2`, `border`, `text-primary`, `text-secondary`, `text-muted`, `accent` (indigo, the only accent), `accent-hover`, `success`, `danger`, `warning` and their `-soft` text shades.
  - Radius: `rounded-control`, `rounded-card`, `rounded-pill`.
  - Type: `text-caption` 12 px minimum, `text-input` 16 px, `text-prescription` 18 px.
  - Motion: `--duration-fast|base|slow` = 120, 200, 320 ms; `--ease-out`, `--ease-in-out`. Use `duration-(--duration-fast) ease-out`; animate transform and opacity only.
- Components and screens use these tokens and the `ui/` components, never raw palette colours (`slate-*`, `indigo-*`) or a background literal (`theme.test.ts` fails otherwise).
- Interactive targets are at least 44 px (`min-h-11`).
- Charts never hold a colour: `charts/palette.ts` names tokens as `var(--color-*)` and `charts/charts.test.ts` checks their contrast (3:1 marks, 4.5:1 text).
- Forms use `ui/Select`, `Field` and `FormSection` with the spacing tokens (`mt-label-gap`, `mt-hint-gap`, `gap-field-gap`, `gap-section-gap`), never hand-written margins.
- One term per concept (block, workout, exercise, set), no vendor name on screen: [docs/ux/glossary.md](docs/ux/glossary.md).

Navigation and sheets:

- The sheet host is mounted once at the App root. The workout's Back handler and history entry exist only while the plan is the screen on show (`planVisible`).
- Three tabs (Today, Plan, Progress) on hash routes (`#/today|plan|progress|privacy`), plus a Settings sheet from the header avatar.
  - The route is the hash of the current history entry; a tab change `replaceState`s it (`useRoute`), so tabs never add a Back step.
  - The tab bar (`TabBar`, 56 px plus the inset, `--tab-bar-h`) shows only on the signed-in plan screens. `--bar-bottom` sits above it.
  - Anything that owns a history entry (a sheet, the workout) goes through `nav.ts` and learns of Back with `onPopped`, never its own `popstate` listener.
  - Routes and tap counts: [docs/ux/information-architecture.md](docs/ux/information-architecture.md).
- **Motion** (`frontend/src/styles/motion.css` plus the tokens): only `transform` and `opacity` animate. Sheets enter and exit in CSS (`@starting-style`, `transition-behavior: allow-discrete`), so closing is instant in state. A sheet drags down to dismiss (`useSwipeDismiss`, 35 percent or a flick). Tab changes go through `withTransition`. `prefers-reduced-motion` zeroes durations and drops transforms.

Today, statistics and the workout card:

- `stats/recommendedDay.ts` picks the next day: the cycle skips the bonus day, it only counts this block's sessions, and a break of 14 days or more (`isLongBreak`, shared with the day status) keeps the same day.
- Every statistic is a pure function in `stats/`:
  - `localDay`/`bucketByMonth`: the local day and month, never the UTC prefix.
  - `weeklyTarget` and `streakWeeks`/`planStreak`: the one streak, consecutive weeks that met the block's weekly target, on every screen.
  - `durationStats`: leaves out 0 and over 6 h, median.
  - `stats/progress.ts`: every Progress number and takeaway.
- Never count what the plan lists as done (use `exercise_end_at`/`exercises_done`).
- An exercise is completed by confirming every set or by swiping its row (`SwipeRow`: right to left; left to right undoes; 24 px edge dead zones; 35 percent or a flick). There is no round check. Drag constants live in `utils/gesture.ts` (8 px slop before the pointer is captured, 4 px before the element follows).
- **The card is in focus mode** ([docs/ux/card-variants.md](docs/ux/card-variants.md)):
  - Every exercise is one grid row: `px-card-x py-card-y`, columns `[title | How to 3rem]`, title 14 px, meta line 4 px under it with the prescription and `0/4` plus dots, a check when done.
  - "How to" is an absolute 44 px button on the title's first-line baseline.
  - `DayCard` opens one row: the first not done, or the one tapped. Finishing it opens the next; undoing a done one reopens it. Every other day is a `DaySummary` row.
  - The open row shows `SetCircles` (entry chunk, works offline) and a value pill on its own line that opens the `setEditor` sheet (large steppers, target, last time).
- Set confirmation:
  - A tap on a circle confirms a set with the numbers prefilled from last time (`loadLastSets`, fetched once at Start) and starts the rest with `rest_s`. A tap on a confirmed one undoes it.
  - A swipe confirms every unconfirmed set with the pill's numbers, starts the rest once, completes the exercise, and flashes "N sets confirmed" with Undo. Swiping back unconfirms exactly those sets (record `<rowKey>::swp` in the draft, never sent).
  - Confirming every set completes the exercise. Undoing a set undoes completion only when confirming all sets had completed it.
- Done sends one `exercises_done` entry for every exercise that is ticked or has a confirmed set; exercises sharing a key are merged and renumbered (`payloadSets`).
- Sets live in `utils/setsStore.ts` (draft key `${storageKey}::sets`). The workout holds ONE `client_id` (in the `::active` record) that every save, Retry and reload reuses.

Tests and chunks:

- Component tests are `*.test.tsx` (Vitest, `npm run test:ui`). `*.test.ts` files run under Node (`npm run test:frontend`), so `data.ts` and `supabase.ts` stay free of browser-only imports.
- The Progress stats and onboarding are lazy chunks: keep new heavy imports out of the entry. Progress (calendar and charts) is ONE lazy chunk, `StatsBody`.
- Every lazy chunk must be listed in `frontend/lazy-chunks.json` (`LAZY_CHUNK_NAMES` in `vite.config.ts` reads it). `npm run check:budget` fails on a built script that is neither precached nor listed (a chunk shared by two lazy chunks included).
- `npm run gen:exercise-ids -- --check` is part of `test:node`.

### Node, Python and tests

- **Node code is ESM TypeScript** (`lib/`, `db/`, `scripts/`, `coach/`):
  - `.ts` import specifiers, `import type`, no `enum` or parameter properties.
  - JSON imports with `with { type: 'json' }`.
  - No `any`; a `!` needs a comment.
  - Two code styles (`biome.json`): `frontend/` has no semicolons at width 100; every other package has semicolons at width 200.
  - Nothing in `lib/` depends on `db/` or PGlite except tests.
- **One door to the database:** `createDb(url)` from `lib/db/client.ts` (one per process) returns `{ query, tx }`.
  - One `pg.Pool`, `max: 1`. TLS unless the host is local, verified when `DATABASE_CA` is set.
  - A read on a connection the pooler closed is retried once; a write never is.
  - Use `$1` placeholders. Inside `tx(fn)` use the `client` it gives you, not `db.query`.
  - `bigint` and `numeric` arrive as strings: cast with `::int` or `Number(...)`.
  - A `uuid` column rejects a non-UUID with `22P02`.
- **Row-level security:** a new table needs `enable row level security` in its migration. If the app is to touch it, it also needs a grant, a policy and a line in `EXPECTED` of `db/tests/inventory-lib.ts`; the inventory and schema tests fail otherwise. Scripts connect as the owner and are unaffected.
- **Tests:**
  - `makeScratchDb()` (`db/testing/scratch.ts`) builds an in-process Postgres with the real migration runner.
  - `asUser(db, id, fn)` runs `fn` under the `authenticated` role with JWT claims, as PostgREST does.
  - To test a CLI, `serveScratchDb(db)` exposes it on a local port. Start the child with an asynchronous `spawn` (a blocking `spawnSync` would deadlock).
  - A suite's tests sit beside the code they test.
- **Logging kinds:** an exercise is logged as `weight_reps`, `reps` (bodyweight) or `time` (a hold).
  - `lib/logging/kind.ts` derives it from the bank's equipment and the timed ids.
  - `coach/run/schedule.ts` writes it as `logging` on every schedule exercise.
  - `frontend/src/utils/setEntries.ts` (`effectiveKind`) derives it for a block saved before.
  - A set row has `weight_kg` (0 for bodyweight and holds), nullable `reps` and nullable `seconds`. Strength charts (estimated one-rep max, weight lifted) count only weight and reps sets above 0 kg.
- **Data format:** dates and timestamps are `TEXT` (`YYYY-MM-DD`, UTC). JSON stays `TEXT` with a `::jsonb` check. Ids are `bigint generated always as identity`. Every `user_id` is `uuid`. Schedules are JSON in `schedules.content` (shape in `frontend/src/types.ts`, built by `coach/run/schedule.ts`).
- **Python admin scripts** use `psycopg` through `scripts/admin/db.py` (`DATABASE_URL`, autocommit, `%s`, `with conn.transaction():`, `prepare_threshold=None` for the pooler). They have no automated tests. Check with `python3 -m py_compile scripts/admin/*.py scripts/tools/*.py` and a manual run.
- **Migrations:** `db/migrations/NNN_description.sql`, applied in filename order, each in one transaction, tracked in `_migrations` (itself RLS-locked).
  - Add a new file for every schema change; never edit an applied one.
  - **Expand-only:** a migration above `004` may not `DROP`, `RENAME`, change a column type or add `NOT NULL` without a default unless it carries `-- approved-destructive: <reason>` (`db/tests/expand-only.test.ts`), because the build migrates before the frontend deploys.
  - `npm run gen:types` regenerates `lib/db/types.ts` after a schema change.
  - `MIGRATIONS_DIR=<dir> node db/migrate.ts` applies another directory.
  - The preferences column `preferences_json` is kept for rollback and no longer written or read.

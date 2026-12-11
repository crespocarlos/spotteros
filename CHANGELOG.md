# Changelog

Owner-facing, newest first. Friends never see it and the app does not link it. Releases are tags on `main`: [docs/runbooks/releases.md](docs/runbooks/releases.md). Migration numbers are in brackets and apply in the first deploy that contains them.

## Unreleased

- Changed: a workout works offline on a phone that never opened its sheets online. The set steppers, the how-to and the crash screen are now part of the offline copy the app keeps (about 13 KiB more), and the build fails if one of them drops out of it. A new version no longer takes over in the middle of a workout: it installs in the background and loads only when no workout is running, no sheet is open (the effort rating after a workout included) and the app is in the background, or at the next start after the app was closed. Sign-in and the forms are never reloaded away. Reload after "This part could not be loaded" or on the crash screen loads the new version; the automatic reload after a stale file no longer happens during a workout, sign-in, a form or with a sheet open. With the app open in two tabs, the other tab also switches to the new version, under the same conditions. `registerSW.js` is no longer built; its `netlify.toml` header rule is gone. [docs/toolchain.md](docs/toolchain.md).
- Added: CI runs the phone browser tests on every pull request, on one project (`small-android`, Chromium) against the tests' fake Supabase; the screenshots, report and traces are uploaded only when it fails. The other phones and WebKit still run by hand or from "E2E (phones)". A new manual workflow, "E2E (local Supabase)" (`e2e-supabase.yml`, no secrets, never on a pull request or a schedule), starts a local Supabase on the runner, applies the repo migrations, enrolls a person with `people.ts`, and runs a real first sign-in: the email code read from the local Mailpit, the privacy notice, onboarding, and a reload that reads it all back from Postgres. [docs/e2e.md](docs/e2e.md).
- Added a migration space for your deployment: `instance/migrations/NNN_description.sql`, applied by `npm run migrate` and the Netlify build after every template migration and recorded as `instance/NNN_description.sql`, so your numbers never collide with the template's. The expand-only and row-level security tests check them too; list their grants and policies in the optional `instance/rls-expected.json` (the keys of `EXPECTED`), and run `npm run test:db` before pushing one, since the build does not. The runner now refuses, before applying anything, two files with the same number in one folder or a `.sql` file not named `NNN_description.sql`, unless every file involved is already applied (then it warns and carries on). `npm run upgrade` runs those checks on `db/migrations/` as the merge would leave it, refuses a file of yours whose name the template uses for other content, and says whether to move the file to `instance/migrations/` or delete a generated sync and run `--next` again. `instance/migrations/` and `instance/rls-expected.json` join `SURFACE`; neither is git-ignored. **If you added your own migration to `db/migrations/`:** move it to `instance/migrations/` before your next upgrade, and make it safe to repeat or rename its `_migrations` row (runbook). [docs/runbooks/migrations.md](docs/runbooks/migrations.md), "Your own migrations".
- Added a **Downstream merge** job to CI: on every pull request and push to `main`, a simulated deployment on the previous release (its own `instance/spotter.config.json` with another name, a light theme and other operator facts, an `instance/logo.svg`, and new cues for one exercise in `data/exercises.json`) merges the change and must have zero conflicts, then pass `npm ci`, the frontend build, the bundle budget, the exercise bank check and `npm run doctor`. Run it with `node scripts/ci/downstream-sim.ts [--tag vX.Y.Z]`. Nothing to do for deployments. [docs/runbooks/releases.md](docs/runbooks/releases.md), "The downstream merge check".
- Changed: the `coach-run` issue closes on a clean full run only when its last alert is more than 3 days old, not its creation, so a long-open issue whose problem recurred yesterday stays open. Each alert stamps its time in the issue body; an issue opened before this update counts from its creation. With Issues switched off the block run no longer fails without saying why: the alert's title and body go to the job summary and a warning annotation ("alert not filed: Issues unavailable", or "GitHub refused" with GitHub's message for any other refusal) and the run is red; a clean run only warns. The issue logic moved to `scripts/ci/coach-alert.ts`; when that script cannot run (a failed checkout or Node setup), the step still opens or comments on the issue with the run link and the generator's outcome (a comment that does not restart the 3-day clock), and the run is red. [docs/runbooks/model-down.md](docs/runbooks/model-down.md).
- Added a "plan overdue" notice: when a person's block ended 2 or more days ago and no new one has arrived, Today says the next block is late, that they can keep training with the last block, and offers "Email support" (when `VITE_SUPPORT_EMAIL` is set); Plan points there. A coach run that stopped silently (scheduled workflows off, a missing secret) now reaches you through your people. [docs/coach.md](docs/coach.md), [docs/runbooks/model-down.md](docs/runbooks/model-down.md).
- Added `COACH_TIME_BUDGET_MINUTES` (10 to 28, default 25; an optional repository variable for the Action, capped below the generator step's 30-minute timeout): every model call is cut to what is left of the budget and nobody new is started once less than one call is left, so a slow model no longer gets the step killed before the summary and the alert are written. The people it did not reach get nothing saved, keep their block, are listed under "Deferred to the next run (time budget)" in the job summary, and come first in the next run, which now visits due people longest waiting first. A first deferral does not alert; a deferred person whose block ends today or earlier does. A deferred backlog counts toward `COACH_MAX_USERS_PER_RUN`. [docs/coach.md](docs/coach.md), [docs/runbooks/model-down.md](docs/runbooks/model-down.md).
- Changed: `npm run doctor -- --strict` is the launch gate. It runs the build's own checks on the instance config (a theme colour the build refuses fails it, with the contrast ratio, the floor and the nearest passing colour, also printed by the build), and, with the GitHub CLI signed in, reads your repository through `gh api` (names only, never values). A secret a workflow needs and lacks, a missing `production` or `backup` environment, a public repository (its Actions logs, alert issues and backup artifacts are visible to others), Issues switched off (the alerts go nowhere) and GitHub not checked at all (no `gh`, signed out, or an `origin` it does not recognise) are warnings; `--strict` turns every warning into a failure. It lists the Netlify variables to check by hand. [docs/self-hosting.md](docs/self-hosting.md), [docs/runbooks/launch.md](docs/runbooks/launch.md).

- Changed: the Actions log, the job summary and the alert issue of the block run no longer carry model API error text or personal details; a person appears only as their 8-hex id prefix. A model error is its HTTP status and the provider's error code (`model API returned 529 (overloaded_error)`), a database error its SQLSTATE and class, a system error its code, any other unexpected error only its type, and the run's JSON summary lists warning rules and counts instead of exercise names. `npm run coach:run` on your own machine (no `CI` or `GITHUB_ACTIONS` set) still prints the full error and the model API's own message. [docs/runbooks/model-down.md](docs/runbooks/model-down.md).
- Database connections now verify the server certificate by default, against the Supabase root CA bundled in `lib/db/supabase-root-2021-ca.pem` (other hosts: the system CAs), in the command-line tools, the Netlify migrate step and the backup workflow. Before, without `DATABASE_CA`, the certificate was not checked. No action for Supabase users. Set `DATABASE_TLS=no-verify` only if your host is not Supabase and its certificate has no public CA. `DATABASE_CA` still overrides the CA.

- **Required action, after deploying this update:** in Supabase, Authentication, Hooks, add **Before User Created** with the Postgres function `public.hook_before_user_created` [019]. Until you do, sign-up stays open as before: anyone with the public anon key can create sign-in accounts, spend your email quota and lock invitees out. With it on, a new account is created only for an address on the list or one reserved with an invite code: the sign-in screen has an "I have an invite code" field, which checks the code (`reserve_invite`, callable without signing in, never consuming the code) before it emails a code or signs in with Google. The code is filled in after sign-in and redeemed as before. People already signed up and people enrolled by hand are unaffected. `npm run doctor` cannot see this setting. To roll back to a build before this one while the hook is on, turn the hook off first, or no new invitee can sign up ([docs/runbooks/releases.md](docs/runbooks/releases.md)). [docs/auth.md](docs/auth.md), [docs/runbooks/launch.md](docs/runbooks/launch.md).
- **Required action:** the command-line tools no longer read `.env`, and stop with an error while one exists. Rename yours to `.env.production` if it holds production values, else to `.env.local`. The tools read `.env.local` by default and `.env.production` only with `--prod` (for example `npm run coach:run -- --user <id> --prod`), and print which file they loaded. `npm run migrate` prints the host and the pending files, and writes to a database that is not on your machine only with `--yes` (`npm run migrate -- --prod --yes`). The Netlify production command is now `npm ci && npm run build -w frontend && npm run migrate -- --yes`: a failed build never migrates, and the migrations still land before the new frontend is published. If your Netlify site settings override the build command of `netlify.toml`, change it there too. `.gitignore` now ignores every `.env.*` file except `.env.example`. [docs/self-hosting.md](docs/self-hosting.md), [docs/runbooks/migrations.md](docs/runbooks/migrations.md).

## v1.0.0 (2026-12-11): one schema file, recorded eval runs

- Added `npm run coach:eval -- --record --yes-spend [--max-usd N] [--case <name>]`: one real block per eval profile from your configured provider and model, saved with its tokens, cost and prompt version in `coach/evals/recorded/<provider>/<model>/`. It spends money, behind the judge's guard (estimate first, `--yes-spend`, key in the shell, cap). The offline `coach:eval` replays committed recordings and adds a section per model to `coach/evals/report.md` (fallback rate, validator failures, retries, tokens and dollars per plan), naming a recording made with another prompt or message as stale and leaving it out of the rates. [docs/coach-quality.md](docs/coach-quality.md), "Recorded real runs".
- **Required action, before you merge this update, if you are on a release before v0.3.0:** the migrations `001_baseline.sql` to `018_terms_version_digest.sql` are replaced by one file, `000_schema_v1.sql` [000], with the same schema. A database that applied all 18 only records the new file, without running it; a fresh one runs it. A database that applied only some of them (for example one on v0.2.0, which has up to `016`) is refused: `npm run migrate` stops the build, names the missing files and applies nothing. Before you merge: merge the tag `v0.3.0` (the last release with the 18 files) and deploy it, so its build applies the missing ones; then take this update (`npm run upgrade` blocks until you do). If you already merged and the build stopped: `git fetch upstream --tags && git worktree add ../spotter-v0.3.0 v0.3.0`, then `MIGRATIONS_DIR=../spotter-v0.3.0/db/migrations node db/migrate.ts` against the database the build migrates, then deploy again. `npm run upgrade` warns that the 18 files changed: expected. A migration of your own numbered `001` to `018`: if `--next` generated it (an equipment or guidance sync), delete it and run `--next` again; never renumber it, or its old list would delete newer keys or overwrite newer guidance. Renumber a hand-written one above the highest (a database that applied it runs it once more), or delete it (runbook). New migrations start at `019`. [docs/runbooks/migrations.md](docs/runbooks/migrations.md), "The schema baseline".

## v0.3.0 (2026-12-11): operator facts, built icons, codename gone

- Added `npm run coach:generate -- --fallback-only --profile <name>`: a block for one of the eval profiles in `coach/evals/profiles/`, printed as JSON with no database, no key and no account, so you can judge the planner before setting anything up. `--profile list` names them.
- **Required action, before you merge this update, for every deployment:** the 16 icon files in `frontend/public/` are no longer tracked or served, and they were not the example logo's. Unless you already have `instance/logo.svg`, do one of these first, or your installed app changes to the example barbell. (a) You have an SVG logo: save it as `instance/logo.svg`, then `git add -f instance/logo.svg && git commit -m "chore: own logo"`. (b) You want the icons you have now, whether or not you changed them: `cp -R frontend/public instance/icons && git add -f instance/icons && git commit -m "chore: keep the current icons"`. Copy, do not `git mv`: a move makes the merge report a rename/delete conflict on every file. Then merge. If you had changed an icon, the merge reports a modify/delete conflict on it: resolve with `git rm -r frontend/public`. Files left in `frontend/public/` stop the build with a message naming both choices.
- **Required action if you edited the privacy notice:** if you edited `frontend/src/content/privacy.ts` or `constants/copy.ts` to name your provider, mail provider or backups, move those facts to the `operator` object of `instance/spotter.config.json` and take the template's files.
- Added the optional `operator` object in `instance/spotter.config.json`: the facts the privacy notice and the delete sheet state (who runs the app, model company and product, host, database company, mail provider, own backups and their retention). Changing provider or backups no longer needs an edit to a tracked file. With `operator.backups.enabled: false` no backup of yours is promised. `MAIL_PROVIDER` and `DELETION_RETENTION` left `constants/copy.ts`. Keys: `instance/README.md`.
- Changed [018]: the version of the notice people accept is the template's month and, when an operator fact the notice prints differs from the template's, a fingerprint of those facts (`2026-12.1a2b3c4d`). Deploying a changed fact asks everyone to accept again on their next visit, with nothing to set; a deployment on the template's facts keeps `2026-12` and asks nobody. `accept_terms` stores either form and refuses only an earlier month. A phone still running the previous build can store the bare month over a fingerprinted version; that person is asked once more.
- Changed: the notice says "a new training block every few weeks" instead of "every month" (the length is `COACH_BLOCK_WEEKS`). The template's terms version stays `2026-12`, so nobody is asked again for this wording.
- Changed: `npm run doctor` reports the operator facts and fails when `COACH_PROVIDER` is not `anthropic` while the notice still names Anthropic (`operator.model.company`).
- Changed: the icon set and favicon are a build product. The build and `npm run dev` render them from `instance/logo.svg` (else the example logo) into the ignored `frontend/.generated/`, only when the logo or accent changed. A ready-made set in `instance/icons/` (all 16 names) is used as it is instead. The 16 tracked files in `frontend/public/` are removed. A deployment with its own config and neither a logo nor that folder gets a warning in the production build log and a line in `npm run doctor`. `npm run customize` writes the config and the logo only, keeps an `operator` object already in the file, and refuses to save over a `spotter.config.json` that is not valid JSON. `@resvg/resvg-js` now runs in the production build (still a dev dependency, installed by the same `npm ci` as Vite).
- Changed: `npm run upgrade` exempts only `instance/spotter.config.json`, `instance/logo.svg` and `instance/icons/` under `instance/` (the README, example and schema are the template's and are now reported when both sides changed them). `docs/customization-surface.md` gained a support table (configurable, patch and expect conflicts, not supported); a test keeps its "Yours" table equal to the tool's list.
- **Required action:** the Python admin scripts are gone, and Python with them (no `psycopg`, no `python-dotenv`). Use `scripts/admin/people.ts`, which prints the database host first:
  - `python3 scripts/admin/enroll_user.py enroll --email <email> --name <name>` is now `node scripts/admin/people.ts enroll --email <email> --name <name>`.
  - `enroll_user.py set-email --user <person> --email <new>` is now `node scripts/admin/people.ts set-email --user <person> --email <new> --yes`. Without `--yes` it is a dry run.
  - `enroll_user.py remove --user <person>` is now `node scripts/admin/people.ts remove --user <person> --yes`. Without `--yes` it is a dry run. `--purge-history` is gone: `remove` never deletes data; to delete a person's data use `scripts/admin/purge.ts`.
  - `list_users.py [--all]` is now `node scripts/admin/people.ts list [--all]`.
  - `enroll` no longer fetches the site before it writes (`--skip-deploy-check` and `NETLIFY_SITE_URL` are gone).
  - `__pycache__/` and `*.pyc` left `.gitignore`: delete `scripts/admin/__pycache__/` from your checkout if you ran the old scripts.
- **Required action:** the **Check Exercise Videos** workflow (`videos.yml`), `npm run check:videos` and its script are removed. Nothing checks recorded videos against YouTube any more. Close any open `video-check` issue; the label can be deleted.
- Removed the one-off cutover tools a fresh install has no data for: `npm run backfill:blocks` (imported Markdown history as `legacy` blocks) and `scripts/admin/claim-null-sessions.ts` (assigned sessions logged before sign-in). A deployment that still needs them can take them from the git history at `v0.2.0`. With the backfill gone, `coach:run` no longer refuses a person who has a schedule or schedule history but no `blocks` row: it plans for them like anyone else. Enrichment no longer refuses such a person's live `Workout N` schedule either: it adds the `legacy` block row. Each run now enriches before it builds, and a new block is numbered after both the highest block and the live `Workout N`, so a live `Workout 22` with no block row is recorded as block 22 and followed by `Workout 23` (block 1 only when there is neither). A dry run and `coach:generate` give the same number, but for such a person their phase and exercise rotation can differ from the real run, which records block 22 first. A schedule enrichment leaves alone no longer raises an alert when the same run saves that person a new block.
- Workflow tests now check only what protects secrets and data (pinned actions, job timeouts, no input or secret in a shell script, the secrets each workflow may read, the `ENABLE_SCHEDULED` gate, the migration and backup safety properties). CI gains an `actionlint` job. Tests that pinned step names, CSS text, file lists or a sentence of a document were deleted; `docs/privacy-review.md` and `docs/coach-quality.md` are no longer compared with the code, so update them by hand.
- **Required action:** the switch that makes the command-line tools skip `.env` is now `SPOTTER_NO_DOTENV=1`. The old name `CEBOLA_NO_DOTENV` is no longer honoured: a command-line tool that finds it set stops with an error naming the new one. Rename it in your own scripts and shell profile.
- Renamed the last internal names that carried the original deployment's codename. The app's device storage keys move from `cebola_*` to `spotter_*`: the app copies each key once at startup, so a saved plan, draft or workout in progress is kept. The backup artifact is `db-backup-<date>` (was `cebola-backup-<date>`); the weekly freshness check counts only the new name, so run **Backup Database** once after the update. The root package is named `spotteros`.
- Renamed the workflow to **Generate Training Blocks** (the file is still `generate-workout.yml`) and its issue to "Training block run needs attention". The issue is found by its `coach-run` label, so an open one keeps working.
- `docs/runbooks/launch.md` is now a checklist for a new deployment on a fresh database.
- Fixed: deleting an account can no longer reopen its invite code. When the invite row could not be deleted, `delete_my_account()` cleared `used_at`, so an unexpired code worked again for anyone holding it; it now revokes the row instead [017].
- Changed: the OpenAI-compatible client forces the one function call (`tool_choice` names `submit_block`) instead of `auto`. A server that rejects a forced tool choice now answers with an HTTP error. Anthropic is unchanged.
- Fixed: `docs/self-hosting.md` no longer tells every deployment to edit `connect-src` in `netlify.toml` (only a custom Supabase domain needs it); the Google authorised origin for development is `http://localhost:5173`.
- Added `COACH_BLOCK_WEEKS` (2 to 8, default 4; a repository variable for the Action): the length of every new training block. The last week is always the deload, the app reads the length from the block's own dates, and blocks already saved keep theirs. Unset behaves as before.
- Added `docs/maintaining-a-downstream.md`: how a deployment takes template releases, what goes to the template and what stays in `instance/`, how to check an update before merging.

## v0.2.0 (2026-12-10): a choice of model provider

### A choice of model provider

- **Required action before taking this release:** the model key is now `COACH_API_KEY` for every provider. `ANTHROPIC_API_KEY` is no longer read (no fallback). GitHub cannot rename a secret: add `COACH_API_KEY` with the same value, delete `ANTHROPIC_API_KEY`, and change your local `.env` the same way. Without it the scheduled run fails at once with "COACH_API_KEY is required" and opens the alert issue; it does not fall back to plain plans. This breaks the configuration surface; while the template is 0.x such a break ships in a minor bump.
- Added `COACH_PROVIDER=openai-compatible` (with `COACH_API_KEY`, `COACH_BASE_URL`, `COACH_MODEL`): any server speaking the OpenAI chat-completions protocol, no new dependency. The default is still Anthropic. Validators, retry loop and fallback apply to every provider. Plan quality was measured on Claude only. The privacy notice must name your provider. See `docs/coach.md` "Other providers".
- Changed: the judge eval (`npm run coach:eval -- --judge`) follows `COACH_PROVIDER` and asks for scores through a tool call. Prices for unlisted models come from `COACH_PRICE_INPUT_PER_MTOK` and `COACH_PRICE_OUTPUT_PER_MTOK`. Earlier judge scores (forced JSON schema, low effort, the SDK's retry) are not strictly comparable.

## v0.1.0 (2026-12-10): the first template release

First public tag of the SpotterOS template.

### Added

- `docs/customization-surface.md`: what a deployment owns (`instance/`, icons, variables) and what stays the template's. `npm run upgrade` warns about files both sides changed outside it and turns on `git rerere` for the merge.
- Light theme: `theme.mode: "light"` in `instance/spotter.config.json`, or Theme in `npm run customize`. Every colour pair is checked for contrast at build time and in a test. A background that does not suit the theme stops the build with the numbers. One build is one theme (no system-setting switch). The error text changed from "too light for the app's text" to "does not suit the dark theme".
- `npm run customize`: a page on your own computer to set the name, two colours and logo, with a live preview and the build's colour checks. Writes `instance/spotter.config.json`, `instance/logo.svg` and the home-screen icons. Nothing leaves your computer. See `instance/README.md`.
- Optional `theme` (`accent`, `appBg`) in `instance/spotter.config.json`, written into the stylesheet at build (app, browser theme colour, installed-app splash). No size change. An accent with unreadable button text or links stops the build.
- `npm run icons`: the icon set and favicon from one square SVG (`instance/logo.svg`, else the template's example). Development tool; existing icons are untouched until you run it. Dev dependency `@resvg/resvg-js` (MPL-2.0, build-time only).
- `npm run doctor` (what a setup is missing), `npm run upstream:link` (adds the git remote `upstream`), `npm run upgrade` (preview; `--apply` merges; `--bridge` once for a repository with no shared history). See `docs/self-hosting.md`.
- Product name read at build time from `instance/spotter.config.json` (sign-in heading, tab, installed app, privacy notice, support email subject, export file name). Default without the file: "Spotter". A deployment commits its own file; it is never part of the template.
- `docs/self-hosting.md` (with the bring-your-own-key notice), `instance/README.md`, a new README top section.
- Admin page in the app: Settings, Admin (`#/admin`). Lists people (names and last workout, never emails), creates and revokes invites (code shown once, only a fingerprint stored), shows the last week's app errors, removes a person in two steps. About 250 bytes in the app; the page loads only when opened. Make yourself admin with `node scripts/admin/admin.ts grant <you> --yes` (dry run without `--yes`); nobody is admin until then. Migration [016] adds the flag, an `admin_actions` log and the functions. Raw data, deleting and releasing accounts stay in Supabase Studio and the CLIs: [docs/admin.md](docs/admin.md).
- MIT licence, community files (contributing, code of conduct, issue and PR templates, `THIRD_PARTY.md`), `SECURITY.md` for a public project.

### Changed

- The scheduled workflows (coach run, smoke check, backup, video check) need `ENABLE_SCHEDULED=true`. **Set the repository variable before merging, or the daily coach run stops without any alert:** `gh variable set ENABLE_SCHEDULED --body true`. Manual runs need nothing.
- People are identified by a random id (`allowed_users.id`); the name-derived slug and its columns are gone [015]. Operator commands take `--user <id, first 8 hex characters, or email>`. Logs and alerts show the 8-character short id.
- Inviting creates the row from the sign-in address and the given name, with no slug. The data export shows `id` in the account block.
- Feedback replaces "Options". Every exercise row has it: the word on the open exercise, a speech-bubble icon beside How to on other rows (Today before Start, Plan). How to also offers it.
- Swaps: up to four alternatives, first the same movement (a main lift may swap to a lighter variation), plus one other exercise for the same main muscle when one fits. Cards say "Same movement" or "Same muscles" and are sized per role. Only exercises logged the same way are offered.
- The daily run adds ids, slots and alternatives to a live block saved before them (legacy "Workout N" included), changing nothing else; the coach then learns from what you did in it. Run it at once: Actions, Generate Training Blocks, `enrich_only` (tick `dry_run` to preview). Until then the sheet says "Alternatives aren't ready for this block yet."
- Rate and Never again work on an older block by exercise name. An unknown name says so; the buttons have full contrast. On a block not yet enriched with no history row for the exercise, a rating waits for the daily update and the sheet says so.
- Closed exercise row: the Feedback icon sits beside "How to" at the right edge; the name gets the space back.
- Screen readers announce each sheet by its title (the exercise name for How to and Feedback).
- Coach: your newest rating of each exercise steers the next block. Among equally fresh exercises, Good comes first and Not for me last. Rotation still comes first. A Not for me whose only reason is *too easy* counts as OK: the coach adds load.
- Coach: a main lift rated Not for me is no longer kept from block to block. Such an exercise is chosen only when no other fits the slot (not already that day, at most twice that week, variety and safety rules kept). Checked in code for both the model and the built-in planner.
- The block says when ratings changed it: "Used your ratings: swapped out …; brought in …" (three names, then "and N more"), naming only exercises your ratings really moved.
- The coach no longer counts a swapped or undone exercise as skipped.

### Exercise options (013)

- Feedback sheet on the open exercise of a workout and beside Close in How to.
- Swap: replace an exercise for the rest of the block with one of up to three stored alternatives (same movement and role, your equipment, no injury conflict). Two taps in a workout; Undo restores the original. Today and Plan show "Swapped from …". Locked once you confirm a set of that exercise.
- Rate: Good, OK or Not for me, with optional reasons and a note. Notes and *Hurts* reach the next block's coach; *Hurts* also leaves the exercise out.
- Never again: the exercise is removed in code before every next block's choice. Settings, Excluded exercises lists them with Restore.

### Fixed

- Sheets stopped opening after the browser closed one by itself (Android's back gesture): the app thought it was still open. It now closes the sheet with its Back step and logs `[sheet]` in the console. This is the one cause reproduced.
- iPhone (WebKit): a sheet could open scrolled down with its title out of sight and the drag handle stuck. Every sheet opens at its top.

### Removed

- Real training history from the tree: `data/users/` is deleted, coach tests use synthetic fixtures.
- Unused `icon-192.png`, `icon-512.png` and `generate_icons.py`.

### Verified

- Audited every signal the coach learns from (ratings, never-again, hard and missed workouts, skipped and stalled exercises, logged sets, swaps). Each already changes the next block. The table in [docs/coach.md](docs/coach.md) names the test for each. Added an end-to-end test for the one that had none (never-again plus two hard workouts). No behaviour changed.

## Before v0.1.0: the work the template started from

### Operations

- The scheduled coach run opens one GitHub issue, naming people by slug, when anyone failed, was skipped (model down, block ends within 2 days), got a fallback plan, has an unknown stored time zone or finished onboarding with no block. 30-minute timeout on the generator step. A manual run can be limited to one person and never edits or closes the issue. The issue closes only after a clean full run once it is 3 days old; a new comment notifies you when the reasons change.
- Crash screen: "Something went wrong" with Reload, a confirmed "Sign out and start fresh" and the support address. The app sends a short error report (screen, kind of error, build; never anything typed; repeats counted; kept 90 days) that `scripts/admin/errors.ts` lists [011].
- Backups: weekly `age`-encrypted database copy kept 30 days, checked for the main tables before encryption, with a weekly freshness check and a restore runbook (restore drill still to do). The privacy notice names it.
- Manual **Migrate Database** workflow (from `main` only). The Netlify build still migrates first. Each migration gives up after 5 seconds waiting for a lock.
- Time zones: the app sends the phone's zone, stored per person [012]. A new block, "who is due", History and the heatmap use it. Unset means UTC as before.
- Daily smoke check: `anon` is still refused everywhere (real argument names per function; a 404 is not a pass) and the JWKS has a key.
- Runbooks: onboarding a friend, removal, secret rotation, model down, blocked screens, GitHub settings, releases, migrations. Docs updated to match the code.
- Privacy notice mentions error reports and the owner's backup. Version moves to `2026-12`: everyone accepts it again, and people on an older version are told it was updated. A test fails when the text changes without a version bump.
- The 192 px and apple-touch icons are no longer precached (about 95 KiB back in the offline budget).

### Group 7: Security, privacy and friends

- Security headers (enforcing CSP, HSTS, no-sniff, cache rules).
- Privacy notice and health disclaimer, shown before sign-in, accepted once per version [007].
- Settings exports everything stored about you and deletes your account [009].
- Invite codes: one-use, expiring; failed attempts limited [008].
- Server-side bounds on Data API writes; at most 20 workouts a day [010].
- The scheduled coach run stops above 25 people due and prints each person's cost. Licence, security policy, README quickstart. The support address is a build setting.

### Group 6: Exercise guidance

- "How to" for every main lift: muscles, where to find the equipment, setup, steps, mistakes, breathing, safety, alternatives [006]. Drafts for the owner to review.
- Videos only when verified, opened after a tap in a privacy-friendly embed; otherwise a "Search YouTube" button. A weekly check opens an issue when a verified video disappears.

### Group 5.5: Coach quality

- Goal-aware plans, rebalancing, a rewritten prompt, an evaluation harness.

### Group 5: Sets and statistics

- Weight and reps per set with last time's numbers beside the target; one save per workout, safe to retry [005].
- Statistics fixed (local days, streaks of weeks that met the plan, no zero-length workouts in averages). Progress screen with list, calendar, heatmap and charts.
- The coach reads what you did.

### Group 4: First run

- Clearer sign-in screen, four-step onboarding with a saved draft, waiting screen with back-off and a way out on every blocked screen.

### Group 3: Design and navigation

- One design system (colours, type, spacing, motion), three tabs (Today, Plan, Progress), a Settings sheet, a recommended-day hero card, drag-down sheets, animations that respect reduced motion.

### Group 2: Workout flow

- Back asks before ending a workout; a started workout survives a reload; one pinned rest timer with beep and vibration; Done is instant with a safe retry; the plan opens from cache before the network answers.

### Group 1: Foundation

- One toolchain (Node 22.18, one lockfile, TypeScript everywhere, Biome), CI in four parallel jobs, a size budget, a slimmer Supabase client and split bundles, generated database types, an expand-only migration rule.

### Before the program

- Multi-user support, Postgres on Supabase with row-level security, the coach planner and exercise bank, onboarding and analytics (pull requests #15 to #31).

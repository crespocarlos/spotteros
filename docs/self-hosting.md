# Self-hosting

You run your own copy: your database, your site, your model key (or [none](#no-model-key)). Nothing talks to anyone else's deployment. Plan on an afternoon the first time. This page is the one path from fork to first invited friend; every variable is in [one table](#variables).

To see the app before you create any account, run `npm run demo` after `npm ci`: the app on your machine, signed in, with a fallback block and some history, and no network ([README](../README.md#try-it-in-one-command)).

## You need

| Service | For | Cost |
|---|---|---|
| [Supabase](https://supabase.com) | the database and sign-in | free tier is enough to start |
| [Netlify](https://www.netlify.com) | serving the app (static build) | free tier is enough to start |
| A model provider ([Anthropic](https://console.anthropic.com) by default), or none ([No model key](#no-model-key)) | the model that writes each plan | **you pay per call; set a spend limit first** |
| [Google Cloud](https://console.cloud.google.com) (optional) | "Sign in with Google"; the email code works without it (leave `VITE_GOOGLE_CLIENT_ID` unset: [auth.md](auth.md#google-sign-in-is-optional)) | free |
| GitHub | the Actions that run the coach, the smoke check and the backup | free for a private repository within the monthly minutes |
| An SMTP provider and a domain you control | the sign-in email: a custom SMTP sender is required ([runbooks/supabase-cutover.md](runbooks/supabase-cutover.md#settings), step 4) | free tiers exist for the provider; the domain is a yearly fee |

Start the SMTP provider first: verifying your domain's DNS records can take hours.

**Bring your own key.** The project ships no model key and no shared account. The coach calls your provider with your key (`COACH_API_KEY`): Anthropic by default, or any server that speaks the OpenAI protocol (`COACH_PROVIDER`, [coach.md](coach.md) "Other providers"). People you invite send their training answers and notes to that provider through your account, and the privacy notice must name it (it names Anthropic today). Without a key, run the [no-model-key mode](#no-model-key): plainer plans, no model call.

## Steps

In order: each step needs the ones before it. Each says where to act, then how to check it worked. Production values go in `.env.production`, which the command-line tools read only when a command carries `--prod` ([how the tools read variables](#how-the-command-line-tools-read-variables)). Steps 1 to 11 come before anyone else is invited.

**`npm run setup`** does the local part of steps 2 to 4 and prints the rest of this list, numbered as here: one line per step, each ending with the link to its section. This page owns the steps; the printed list is their short form. It asks for the name and the variables, writes `instance/spotter.config.json` and one env file (mode 600), runs `npm run migrate` only after you confirm the host it prints, then `npm run doctor`. It never replaces an env file (doctor says what an existing one lacks), replaces the config only with `--overwrite-config`, and never echoes or prints a password or key. `--dry-run` writes nothing; `--yes` asks nothing, takes the values from flags and shell variables (the top of `scripts/setup.ts`) and migrates only with `--migrate`. It asks which env file to write, `.env.local` or `.env.production`; for the production file of step 3 you can also pass `--env production` (`--yes` without it writes `.env.local`). Each step still says how to do it by hand.

### 1. Copy the project

On GitHub, **Use this template** (or fork), then clone your copy, `npm ci` and `npm run upstream:link`. Make the repository **private**: on a public one anyone can read the Actions logs, job summaries and alert issues of the block run and download the backup artifacts (encrypted, but still a copy of your database). GitHub keeps a fork of a public repository public, so use the template for a private copy. A repository made with "Use this template" shares no history with the template: run `npm run upgrade -- --bridge --yes` now, once ([Updating from the template](#updating-from-the-template)).

**Check:** `npm test` passes (it needs no database, key or env file), and `git remote` lists `origin` and `upstream`.

### 2. Name it

`npm run setup` (it asks for the name), `npm run customize` (a page on localhost, with colours and logo) or `cp instance/spotter.config.example.json instance/spotter.config.json` and edit `brand.name` and `brand.shortName`. Add `instance/logo.svg` for your icons. Keep both in your repository with `git add -f` ([instance/README.md](../instance/README.md)).

**Check:** `npm run doctor` prints `ok    instance config: brand "<your name>" from the own file`.

### 3. Create the Supabase project

On [supabase.com](https://supabase.com), create a project. `npm run setup -- --env production` asks for the values below and writes `.env.production`; or `cp .env.example .env.production` and fill in, from the project's **Connect** dialog and Project Settings: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (API), `DATABASE_URL` (the transaction pooler, port 6543) and `DATABASE_URL_DIRECT` (the session pooler, port 5432). What each one is: [Variables](#variables).

**Check:** `npm run migrate -- --prod` prints `database: <your host>` and the pending files, then stops with "Nothing was applied: this database is not on this machine": the address, password and certificate work.

### 4. Migrate

`npm run migrate -- --prod --yes` (or answer yes when `npm run setup -- --env production` asks, after it prints the host). Every Netlify production build runs the same command later; running it now creates the tables and the sign-up hook function that step 5 needs ([runbooks/migrations.md](runbooks/migrations.md)).

**Check:** it prints `apply 000_schema_v1.sql` and on through the newest migration, then `Done. <n> migration(s) applied.`. Run it again: `Nothing to migrate.`.

### 5. Sign-in: the email code, Google optional

In the Supabase dashboard, work through [the Supabase checklist](runbooks/supabase-cutover.md#settings) (Google sign-in, its step 1, is optional), copying its Email OTP length into `VITE_OTP_LENGTH`. Two settings guard accounts: step 2, "Confirm email" on, stops an unconfirmed sign-up from taking over an enrolled address; step 8, the sign-up hook, is **LAUNCH-BLOCKING**: until it is on, anyone with the public anon key can create sign-in accounts.

**Check:** Authentication, Providers, Email shows "Confirm email" on, and Authentication, Hooks lists **Before User Created** with `public.hook_before_user_created`. With a Supabase personal access token in the shell (`SUPABASE_ACCESS_TOKEN=... npm run doctor -- --prod`), doctor reads these settings, read only, and warns on each launch-blocking one that is wrong; step 10 proves the hook from the sign-in screen either way.

### 6. Netlify

On [Netlify](https://www.netlify.com), add a site from your repository. `netlify.toml` holds the build command (build, then migrate; Netlify publishes only when both succeed). In Site configuration, Environment variables, set every variable whose [row](#variables) says Netlify, and put `VITE_SUPPORT_EMAIL` and `VITE_OTP_LENGTH` in `.env.production` too, so `npm run doctor` sees them. Turn on failed-deploy email notifications (Site configuration, Notifications): without them a failed migrate step is silent and the site keeps the old deploy. A hosted Supabase project needs no `netlify.toml` edit; a custom Supabase domain does ([runbooks/csp.md](runbooks/csp.md)).

With the [Netlify CLI](https://docs.netlify.com/api-and-cli-guides/cli-guides/get-started-with-cli/) installed and this checkout linked (`netlify login`, `netlify link`; or `NETLIFY_AUTH_TOKEN` and `NETLIFY_SITE_ID` in the shell), `npm run doctor` lists the names of the site's production build variables (`netlify env:list`; it keeps the names and drops the values) and warns on each required or launch-blocking row that is missing. Without the CLI it prints the list to check by hand.

**Check:** the deploy log has no `!!! WARNING` and its migrate step says `Nothing to migrate.`; the site shows the sign-in screen with your name; `VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... node scripts/smoke.ts` ends with `<n> of <n> checks passed` ([runbooks/smoke.md](runbooks/smoke.md)).

### 7. GitHub: secrets, variables, environments

In the repository's Settings: Issues on (General, Features: the block run, the smoke check and the backup report a failure as an issue), the environments `production` and `backup`, and the Actions settings of [runbooks/github-settings.md](runbooks/github-settings.md). Add every secret and variable whose [row](#variables) names GitHub, except the model key (step 8) and `ENABLE_SCHEDULED` (step 11). `npm run setup -- --github` does it from `.env.production` (signed in with `gh auth login`): it lists each secret and variable a workflow reads that the file holds, by name and place (the repository, or the environment `production` or `backup` when only that environment's workflow reads it), asks once, then sets each with `gh secret set` or `gh variable set`, the value on stdin, never on the command line or the screen. It skips names already set unless `--overwrite`, never sets `ENABLE_SCHEDULED`, skips an environment that does not exist yet, never copies an environment secret that is already a repository secret (leave it there, or delete it and rerun), and `--dry-run` sets nothing. It refuses the template's repository or the `upstream` remote's as "origin", and a public repository unless `--allow-public`. It sets `COACH_API_KEY` too when the file holds it: set the spend limit of step 8 first. By hand: `gh secret set <NAME>` (it asks for the value; add `--env production` for `DATABASE_URL_DIRECT`, `--env backup` for `BACKUP_DATABASE_URL` and `BACKUP_AGE_PUBLIC_KEY`) and `gh variable set <NAME>`. For the backup, make an `age` key pair and keep the private key offline in two places ([runbooks/restore.md](runbooks/restore.md)); with no backup of yours, set `operator.backups.enabled` to `false` ([instance/README.md](../instance/README.md)) and skip the `BACKUP_*` secrets.

**Check:** `gh secret list`, `gh secret list --env production` and `gh variable list` show the names; step 10 compares them with what each workflow reads.

### 8. The model: a key, or no key

With a key: create one with your provider for this app alone, set a monthly spend limit and a notification below it ([runbooks/security.md](runbooks/security.md)), then add it as the GitHub secret `COACH_API_KEY` and to `.env.production`. Another provider than Anthropic also needs `COACH_PROVIDER`, `COACH_BASE_URL`, `COACH_MODEL` and `operator.model` ([coach.md](coach.md#other-providers)). Without a key: [No model key](#no-model-key).

**Check:** Actions, **Generate Training Blocks**, Run workflow with `dry_run` ticked: the run is green and its job summary is headed "Training block run (dry run: nothing saved)". Nobody is due yet, so the key itself is first used for your own block (step 10).

### 9. Review the privacy notice

The privacy notice in `frontend/src/i18n/en/account.ts` is a draft template, not legal advice. Review it against how you run the app ([privacy-review.md](privacy-review.md), [you-are-the-controller.md](you-are-the-controller.md)); the facts about your deployment go in the `operator` object of `instance/spotter.config.json`, not in that file.

**Check:** `#/privacy` on your site names your model company, host, database and backup promise.

### 10. Pass the launch gate, then invite yourself

Sign in to the [GitHub CLI](https://cli.github.com) (`gh auth login`) and run `npm run doctor -- --prod --strict`. It runs the build's own checks on the instance config, checks the variables of `.env.production`, and reads your repository's settings and the names of its secrets and variables (never a secret's value; of the variables, only `BACKUP_RETENTION_DAYS`, a day count): a missing or uncommitted `instance/spotter.config.json`, a secret a workflow needs and lacks, a missing environment, a backup kept for other days than the notice promises, a public repository, Issues off and GitHub left unchecked are warnings, which `--strict` turns into failures. With `SUPABASE_ACCESS_TOKEN` in the shell it also checks the Supabase settings of step 5 ("Confirm email", the Email OTP length against `VITE_OTP_LENGTH`, the sign-up hook, the SMTP sender, sign-ups allowed), and with the Netlify CLI linked the site's variable names (step 6); a wrong setting or a missing name is a warning. Without them it prints one info line each, and you check those by hand.

Then `node scripts/admin/invite.ts create --name "Your Name" --prod`. On the sign-in screen press "I have an invite code", enter it, sign in with an email code (and with Google, if you offer it) and finish onboarding. Make yourself admin: `node scripts/admin/admin.ts grant <your email> --prod --yes` ([admin.md](admin.md)); `node scripts/admin/admin.ts list --prod` prints your id. Write your first block: Actions, Generate Training Blocks, with `user` set to the first 8 characters of your id (never a name or an email: run inputs are visible in the repository).

**Check:** doctor ends with `0 failures, 0 warnings`. The email code signed you in (so `VITE_OTP_LENGTH` is right). An email code asked for an address that is not invited, with no invite code typed, is refused with "This app is invite-only" (so the hook is on). Today shows your block.

### 11. Turn on the automatic jobs

Run each once by hand from Actions: **Backup Database** (an artifact `db-backup-...` appears and the log names `public.sessions` and `public.allowed_users`) and **Smoke Check**. Open the app on iOS and Android and run the [runbooks/csp.md](runbooks/csp.md) checklist. Throw an error on a test account and find it in `node scripts/admin/errors.ts list --prod`. Run the first real delete on a throwaway account ([runbooks/security.md](runbooks/security.md)). Turn on branch protection and push protection ([runbooks/github-settings.md](runbooks/github-settings.md)). Last, set the repository variable `ENABLE_SCHEDULED` to `true`: without it nothing runs on a schedule (the daily block run, the smoke check, the weekly backup and its freshness check). Optionally, also set `COACH_FIRST_BLOCK_RUN` to `true` so a new person's first block comes within about an hour instead of with the next daily run. It runs every 30 minutes and bills about 1,320 Actions minutes a month even with nobody new: turn it on for a public repository, or when your Actions allowance is paid for or mostly unused, not on a private repository on GitHub Free ([coach.md](coach.md#block-automation), "First block").

**Check:** `npm run doctor -- --prod` prints `ok    github ENABLE_SCHEDULED`, and the next morning Actions lists a green scheduled run of Generate Training Blocks (with `COACH_FIRST_BLOCK_RUN`, one within the hour too).

### 12. Invite the first friend

`node scripts/admin/invite.ts create --name "Mia Costa" --prod` prints a one-use code once: send it privately. They sign in the way you did in step 10 and finish onboarding; the next daily run writes their first block (with `COACH_FIRST_BLOCK_RUN`, usually within an hour), or run `npm run coach:run -- --user <their id> --prod` now.

**Check:** `node scripts/admin/people.ts list --prod` lists them, and their Today shows a block.

Soon after: the restore drill, Dependabot and the yearly review ([runbooks/launch.md](runbooks/launch.md#soon-after)).

## No model key

A supported mode for a deployment with no model account: the coach plans every block with its deterministic planner, the one it falls back to when a model fails ([coach.md](coach.md#choosing-exercises-without-a-model)).

- **What people get:** the same rules as a model block (sets, reps, rest, volume bands, phases, the deload, equipment, injuries, exclusions and rotation) and the same validators, with the "What changed and why" reasons, which code writes. What they do not get: the day briefs, the block note, and any reading of free text (their notes and session remarks are not used). No training data leaves your database. The privacy notice still names the model company of `operator.model`: review that sentence ([privacy-review.md](privacy-review.md)).
- **Turn it on:** set the repository variable `COACH_FALLBACK_ONLY` to `true` (`gh variable set COACH_FALLBACK_ONLY --body true`) and leave the `COACH_API_KEY` secret out. Put `COACH_FALLBACK_ONLY=true` in `.env.production` too, so `npm run coach:run -- --prod` and `npm run doctor` agree. The block run then plans with no model, its job summary opens with a "No model: fallback-only" warning, and a fallback it asked for never opens the alert issue. `npm run doctor` gives no warning for the missing key. It reads only the variable's name, never its value, so it says the run has no key only if the value is exactly `true`. Any value but `true` or `false` stops every `coach:run`.
- **Switch to a key later:** add the `COACH_API_KEY` secret (and the line in `.env.production`), then delete the variable (`gh variable delete COACH_FALLBACK_ONLY`) and the line. Delete it rather than set it to `false`: doctor sees only that the variable exists, so while it is there beside the key it prints an info line saying the key may be unused. Blocks already saved stay; each person's next block comes from the model. To replace a live block now: `npm run coach:run -- --user <person> --prod`, which starts a new block, number and all ([runbooks/model-down.md](runbooks/model-down.md)).

With neither a key nor the variable, the block run stops with "COACH_API_KEY is required" and opens the alert issue.

## Variables

Every environment variable, secret and repository variable the template reads. Where: **env file** is `.env.local` or `.env.production` at the repository root; **Netlify** is Site configuration, Environment variables; **GitHub secret** and **GitHub variable** are Settings, Secrets and variables, Actions; a **GitHub environment** is Settings, Environments. **Launch-blocking**: the app builds and runs without it, but do not invite anyone until it is right.

| Name | Where it is set | Need | What it does |
|---|---|---|---|
| `VITE_SUPABASE_URL` | env file, Netlify, GitHub secret | Required | The Supabase project URL, built into the app. The smoke check (`smoke.yml`, `scripts/smoke.ts`) reads it too. |
| `VITE_SUPABASE_ANON_KEY` | env file, Netlify, GitHub secret | Required | The public anon (publishable) key, built into the app; public by design. Never a service key. |
| `VITE_SUPPORT_EMAIL` | env file, Netlify | Launch-blocking | The address on the privacy page, behind every "Email support" and on the crash screen. Unset: no link, and the build logs a `!!! WARNING`. |
| `VITE_OTP_LENGTH` | env file, Netlify | Launch-blocking | Digits of the emailed sign-in code, 6 to 10 (default 6). Must equal Supabase's Email OTP length, or nobody can sign in with a code. |
| `VITE_GOOGLE_CLIENT_ID` | env file, Netlify | Optional | The Google OAuth client (type Web application) for "Sign in with Google". Unset: the email code alone, and the notice leaves Google out ([auth.md](auth.md#google-sign-in-is-optional)). |
| `DATABASE_URL` | env file, GitHub secret | Required | Postgres through the transaction pooler (port 6543): the coach, the admin scripts and the block run. |
| `DATABASE_URL_DIRECT` | env file, Netlify, GitHub environment `production` | Required | Postgres through the session pooler (`aws-0-<region>.pooler.supabase.com:5432`, IPv4) for `npm run migrate`: the Netlify build and `migrate.yml`. The `db.<ref>.supabase.co` host is IPv6-only without Supabase's paid add-on. |
| `DATABASE_CA` | env file, Netlify, GitHub secret or environment | Optional | Another CA to verify the database certificate against (PEM, `\n` for a newline). Unset: the bundled Supabase root (`lib/db/supabase-root-2021-ca.pem`), or the system CAs for another host. |
| `DATABASE_TLS` | env file, Netlify | Optional | `no-verify` keeps TLS on but skips the certificate check, with a warning: only for a non-Supabase host with no public CA. Any other value is refused. |
| `BACKUP_DATABASE_URL` | GitHub environment `backup` | Required with backups | The session pooler URL for the weekly `pg_dump` (`backup.yml`), with no `sslmode=`. Not needed when `operator.backups.enabled` is `false`. |
| `BACKUP_AGE_PUBLIC_KEY` | GitHub secret, or environment `backup` | Required with backups | Your `age` public key: the dump is encrypted to it. The private key stays offline ([runbooks/restore.md](runbooks/restore.md)). |
| `BACKUP_RETENTION_DAYS` | GitHub variable, or of the environment `backup` (which wins) | Optional | Days `backup.yml` keeps each encrypted backup (default 30). Must equal `operator.backups.retentionDays`, the days the notice promises; `npm run doctor` compares them and checks both limits that follow. Keep at least 10, the age up to which the weekly freshness check (`smoke.yml`) counts a backup as fresh: a backup that expires first opens a stale-backup issue (after a late weekly run, or a check run by hand at the end of the week). GitHub keeps an artifact at most 90 days in a public repository and up to 400 in a private one (Settings, Actions, General, "Artifact and log retention", default 90). |
| `BACKUP_PG_MAJOR` | GitHub variable | Optional | The major version of the `pg_dump` client `backup.yml` installs (default `17`). It must be at least your Supabase Postgres major (Project Settings, Database). |
| `BACKUP_SCHEMAS` | GitHub variable | Optional | The schemas `backup.yml` dumps, separated by spaces (default `public auth`). Must include `public`. `public` alone when the pooler role is refused on `auth` ([runbooks/restore.md](runbooks/restore.md)). |
| `COACH_API_KEY` | env file, GitHub secret | Required, unless no-key mode | The model key, whatever the provider. Also used by `coach:eval -- --judge` and `--record`. |
| `COACH_FALLBACK_ONLY` | env file, GitHub variable | Optional | `true`: the [no-model-key mode](#no-model-key), every `coach:run` plans with the deterministic planner. To use the model, delete the variable rather than set it to `false`: `npm run doctor` reads only its name. |
| `COACH_PROVIDER` | env file, GitHub variable | Optional | `anthropic` (default) or `openai-compatible` ([coach.md](coach.md#other-providers)). Another provider also needs `operator.model.company`. |
| `COACH_BASE_URL` | env file, GitHub variable | Required with `openai-compatible` | The server root before `/chat/completions`. |
| `COACH_MODEL` | env file, GitHub variable | Optional; required with `openai-compatible` | The model id (default `claude-sonnet-5-5`). |
| `COACH_EFFORT` | env file | Optional | Model thinking effort: `low`, `medium` (default), `high` or `off`. `generate-workout.yml` does not pass it, so the block run uses the default. |
| `COACH_BLOCK_WEEKS` | env file, GitHub variable | Optional | Weeks per block, 2 to 8 (default 4; the last week is the deload). |
| `COACH_MAX_USERS_PER_RUN` | env file, GitHub variable | Optional | `coach:run --all-expired` and `--new-only` refuse to start above this many due people (default 25). |
| `COACH_FIRST_BLOCK_RUN` | GitHub variable | Optional (step 11) | `true` adds the first-block run (`coach:run --new-only`) every 30 minutes, with `ENABLE_SCHEDULED`: a new person's first block within about an hour instead of the next daily run. About 1,320 Actions minutes a month even when idle: for a public repository or a paid or unused allowance ([coach.md](coach.md#block-automation), "First block"). Unset: off. |
| `COACH_TIME_BUDGET_MINUTES` | env file, GitHub variable | Optional | Wall-clock minutes of one run, 10 to 28 (default 25); people it does not reach are deferred to the next run. |
| `COACH_PRICE_INPUT_PER_MTOK` | shell | Optional | With `COACH_PRICE_OUTPUT_PER_MTOK`: USD per million input tokens for a model missing from `coach/model/prices.ts`, for `coach:eval -- --judge` and `--record`. |
| `COACH_PRICE_OUTPUT_PER_MTOK` | shell | Optional | The same, for output tokens. |
| `ENABLE_SCHEDULED` | GitHub variable | Required, set last (step 11) | `true` turns on the scheduled runs: the daily block run (and the first-block run, with `COACH_FIRST_BLOCK_RUN`), the smoke check, the weekly backup and its freshness check. Unset in a fresh copy. |
| `TEMPLATE_UPDATE_TOKEN` | GitHub secret | Optional | A fine-grained personal access token for this repository only (Contents, Pull requests and Workflows: Read and write). The **Template update** workflow pushes and opens its pull request with it, so CI runs on that pull request and an update that changes a workflow can be pushed. Unset: the workflow token, with neither ([Updating from the template](#updating-from-the-template)). |
| `SUPABASE_ACCESS_TOKEN` | shell | Optional | A Supabase personal access token (supabase.com/dashboard/account/tokens). With it, `npm run doctor` reads the project's auth settings (`GET /v1/projects/{ref}/config/auth`, read only) and checks the launch-blocking ones of [the Supabase checklist](runbooks/supabase-cutover.md#settings). Doctor reads it from the shell only, never from an env file, and nothing writes it anywhere. It can change every project of your account: pass it for one command (`SUPABASE_ACCESS_TOKEN=... npm run doctor -- --prod`) and revoke it when done. |
| `SPOTTER_NO_DOTENV` | shell | Optional | `1`: the command-line tools read no env file (CI sets it). |
| `MIGRATIONS_DIR` | shell | Optional | `node db/migrate.ts` applies this folder alone, with no instance migrations ([runbooks/migrations.md](runbooks/migrations.md)). |

Not listed: names the platforms set (`CI`, `GITHUB_*`, Netlify's `COMMIT_REF`, `CONTEXT` and `BRANCH`), the block run's own step inputs (`PERSON`, `DRY_RUN`, `RUN_OUTCOME`) and test-only names (`E2E_*`, `UPDATE_SNAPSHOTS`; [e2e.md](e2e.md)). `CEBOLA_NO_DOTENV` is retired: a tool that finds it set stops and names `SPOTTER_NO_DOTENV`. Workflows, triggers and the secrets each reads: [runbooks/README.md](runbooks/README.md).

### How the command-line tools read variables

The command-line tools (`migrate`, `coach:*`, `doctor`, the admin scripts) read their variables from one file at the repository root, from any directory you run them in: `.env.local` by default, for a local or development database and key, and `.env.production` only when the command carries `--prod` (`loadLocalEnv` in `lib/env/load-env.ts` removes the flag before the tool reads its arguments). Copy `.env.example` to the one you need. Each tool prints the name of the file it loaded on stderr, never a value. A variable set in the shell wins over both, so read the host each tool prints before you confirm, and a plain `.env` stops every command until you rename it. `SPOTTER_NO_DOTENV=1` makes every tool ignore the files (CI sets it): use it to only look, with nothing but what your shell sets. `migrate` also asks for `--yes` before it writes to a database that is not on your machine ([runbooks/migrations.md](runbooks/migrations.md)). Tests never need a database, a key or an env file. Dev server, tests and the size budget: [toolchain.md](toolchain.md).

## Operating it

The commands act on the database of `.env.local`; add `--prod` to act on production ([how the tools read variables](#how-the-command-line-tools-read-variables)).

### Invite a person

Invite with a one-use code (`node scripts/admin/invite.ts create --name "Mia Costa"`), or enroll an address by hand: the commands, the sign-in that follows and every later fix are in [runbooks/people.md](runbooks/people.md).

### Enroll a person by hand

`node scripts/admin/people.ts enroll --email <email> --name <name>`: [runbooks/people.md](runbooks/people.md#let-someone-in).

### Block cycle

A GitHub Action generates a block daily for people whose schedule has expired or ends tomorrow, and with `COACH_FIRST_BLOCK_RUN=true` first blocks every 30 minutes: schedules, manual runs and the cost are in [coach.md](coach.md#block-automation). When anyone failed, was skipped, got a fallback plan or has no block, the run opens or updates one GitHub issue (label `coach-run`, short ids only): [runbooks/model-down.md](runbooks/model-down.md).

### Routine operations

- **Migrations** run in every Netlify production build, after the frontend is built and before it is published. **Actions, Migrate Database** runs the same runner earlier, behind the `production` environment's approval. Expand-only rule: [runbooks/migrations.md](runbooks/migrations.md).
- **Backups:** every Sunday an `age`-encrypted `pg_dump` is kept as a workflow artifact for `BACKUP_RETENTION_DAYS` days (default 30), the days the notice promises. Restore with your offline private key ([runbooks/restore.md](runbooks/restore.md); the restore drill is still to be done).
- **Smoke check:** daily ([runbooks/smoke.md](runbooks/smoke.md)).
- **Errors:** people see a reload screen with the support address; the report reaches `node scripts/admin/errors.ts list` ([runbooks/errors.md](runbooks/errors.md)).
- **Releases** are tags with a [CHANGELOG.md](../CHANGELOG.md) entry ([runbooks/releases.md](runbooks/releases.md)). Repository settings to switch on: [runbooks/github-settings.md](runbooks/github-settings.md).
- Row-level security: [rls.md](rls.md). Headers and CSP: [runbooks/csp.md](runbooks/csp.md). Exercise bank: [coach.md](coach.md#exercise-bank).
- The privacy notice and medical disclaimer are public at `#/privacy`. People export and delete their data from Settings.

## Updating from the template

The one procedure for taking a template release. Why a deployment stays mergeable, and dependency updates: [maintaining-a-downstream.md](maintaining-a-downstream.md). How the template cuts a release: [runbooks/releases.md](runbooks/releases.md).

**The short way: one pull request.** Everything below, from the branch to the pull request, in one command:

```bash
npm run upstream:link              # once
npm run upgrade -- --pr            # [--to <tag>|main] [--no-checks] [--draft]
```

It previews the latest release, merges it on a new branch `template-update/<tag>` (the branch you were on is untouched), runs `npm ci`, `npm test` and `npm run doctor`, pushes, and opens a pull request against your branch with `gh` (installed and signed in). The description holds the required actions as a checklist, each check's result (the last lines of a failed one), and the whole preview. A required action does not stop `--pr`: it heads the pull request, and merging that pull request is what deploys the update, so do the "before you merge" ones first. While an update pull request is open, `--pr` names it and opens no other. On a conflict it opens nothing, undoes the merge and the branch, and names the files: resolve it the long way below. A failed check still opens the pull request: fix it on the branch.

**Or let GitHub open it.** The **Template update** workflow (`.github/workflows/template-update.yml`) runs the same command every Monday once `ENABLE_SCHEDULED` is `true`, or by hand (Actions, Template update, Run workflow, optionally with a tag or `main`). It never runs in the template itself. Give it the `TEMPLATE_UPDATE_TOKEN` secret ([Variables](#variables)): with the workflow token alone, GitHub starts no CI on the pull request it opens, refuses to push an update that changes a file under `.github/workflows/`, and needs Settings, Actions, General, "Allow GitHub Actions to create and approve pull requests". A conflict fails the run, and GitHub emails you about it.

**The long way**, each step by hand:

```bash
npm run upstream:link              # once: adds the git remote "upstream" (the template's GitHub address, or pass your own)
git checkout -b chore/upgrade-<tag>
npm run upgrade                    # fetches and previews the latest release: changelog since your version, required actions, new migrations, what runs with your secrets, files you changed outside the surface; changes nothing
npm run upgrade -- --apply         # merges that release tag (a merge commit, git rerere on; on a conflict it lists the files and how to abort) and records it
npm ci && npm run doctor && npm test    # then push and open the pull request; your build applies any new migrations before the frontend deploys
```

- **The target** is the template's newest release tag (`vX.Y.Z` on its `main`; [versions](runbooks/releases.md#versions)). `--to v1.2.0` picks another release; `--to main` takes the unreleased `main` too. You may merge every tag or skip some. A tag older than the version you are on, or one the template does not have, is refused before anything is merged.
- **The version you are on** is `instance/template-version`: `--apply` (and `--bridge --yes`) writes it in the merge commit, as the tag (`v1.2.0`) or, for `--to main`, the latest release plus the commits after it (`v1.2.0-3-gabc1234`). The template's `.gitignore` lists it and the tool adds it with `-f`, so it is yours and never conflicts. It is read from your last commit, never from the working tree. Without it, the newest template release in your history counts; with neither, every release's notes are shown. The template's tags are fetched into `refs/upstream-tags/` (`git log upstream-tags/v1.2.0`), apart from your own tags, so a tag of yours never counts as a release or blocks the fetch.
- **The changelog** sections after your version up to the target are printed in the preview. A line that starts with "Required action" stops `--apply` before it merges and is listed again at the end. Do the ones marked "before you merge" (for example a renamed secret) before the merge reaches production, plan the others, then run `npm run upgrade -- --apply --ack-required`. What a release may change under you and what it must announce: [compatibility.md](compatibility.md).
- **New migrations** run at your next build. The template adds columns and tables in one release and removes them in a later one ([runbooks/migrations.md](runbooks/migrations.md#expand-deploy-contract)), so old and new code both run against the new schema.
- **Your overlays** (`instance/exercises.json`, `instance/equipment.json`) are checked against the release's lists before `--apply` merges: if the release now ships an id or key you add, or drops one you override, the upgrade stops and names the entry. Give your entry another id or key, or, when the template now ships the same exercise, move your fields under `override` (history logged under an id stays with that id).
- Your `instance/spotter.config.json` is not part of the template, so it never conflicts. Everything else you changed can: the preview warns about every file you and the template both changed outside [the customization surface](customization-surface.md), and `--apply` merges with `git rerere` on, so a conflict you resolve once stays resolved.
- **A repository made with "Use this template"** (or from a history-free copy) shares no history with the template, so a plain merge conflicts on every file. Run `npm run upgrade -- --bridge` once, right after you create it. It lists how many files differ from the template and, with `--yes`, records the template's `main` (what "Use this template" copies; `--to <tag>` if you made the repository from that release) as merged and keeps every file of yours. Anything the template has and you lack at that moment is never merged later, and a later template edit to a file you removed conflicts, so bridge early and on the branch you deploy from. Never bridge twice: if `upgrade` says there is no shared history after you bridged, the template rewrote its history. Read `git log upstream/main` and merge by hand. A fork shares history and needs no bridge.
- **Everything you merge runs with a secret or with your people's data**, not only a few files: link only a template you trust. The preview groups every changed file by where it runs and what it can read there: `npm ci` and `npm run` (dependency install scripts, the `prepare` hook, the package scripts; your shell and env files, GitHub Actions, the Netlify build), workflows (which repository secrets each job gets), the Netlify build (`DATABASE_URL_DIRECT`, the database owner), migrations (run as the database owner), the coach and command-line tools (`COACH_API_KEY` and `DATABASE_URL` in Actions, your env files locally), the app (people's sessions in their browsers), your coding agent's instructions (`AGENTS.md`, `CLAUDE.md`, `.claude/`, `.cursor/`, `.github/*instructions*`: it runs with your shell and env files) and `.gitignore` (what keeps your env files out of commits). Only the other docs are counted apart; a file no rule places is listed by name as "unclassified". Read the diffs, most dangerous first, before `--apply`: `git diff HEAD...upstream-tags/<tag> -- <file>`. The tool refuses a shallow clone.
- If the preview warns that the template changed a migration you already have, read the diff before you merge.
- **Renamed variables.** The preview also lists the variables and secrets those releases renamed, newly require or no longer read (the template's `scripts/upgrade-notes.json`, read from the target's file; [its format](runbooks/releases.md#the-upgrade-notes-that-npm-run-doctor-and-npm-run-upgrade-read)). That list is advice, not a second stop. After the merge, `npm run doctor` checks every note in your env file and on GitHub (secrets of the repository or its environments, variables). It warns when one is still set under its old name and missing under the new one, naming both and the release: `github secret COACH_API_KEY: missing; you still have the secret ANTHROPIC_API_KEY (renamed to COACH_API_KEY in v0.2.0, ...)`, with the fix. It also warns when a newly required one is missing (`required NAME`, `github secret NAME`, `github variable NAME`). `--strict` fails on either. A removed name still set is info (`removed NAME`). With the Netlify CLI linked it checks the Netlify names the same way (`netlify NAME`); otherwise it names any Netlify rename or required name to check there by hand.
- `npm run doctor` lists what is missing in your setup, here and on GitHub. It prints names, never a secret's value.

**Safe to merge when:**

- the merge reports 0 conflicts;
- `npx biome ci .`, `npm run typecheck`, `npm test` and `npm run build -w frontend && npm run check:budget` pass;
- `npm run dev` looks like production: brand name, colours, icons, home screen entry. Deploy previews are off (`netlify.toml`) and no test sees a deploy, so compare by eye.

After the deploy, check the live site the same way.

## You are the operator

- Running this for friends makes you the data controller: what the app holds and where, and what you must decide (contact, retention, backups, export, deletion, your processors' DPAs), is on one page: [you-are-the-controller.md](you-are-the-controller.md).
- The privacy notice in `frontend/src/i18n/en/account.ts` is a **draft template**, not legal advice. Review every sentence against how you run the app ([privacy-review.md](privacy-review.md)) before you invite anyone. The facts about your deployment (who runs it, the model company, the host, your backups) are the `operator` object of `instance/spotter.config.json`, so stating them needs no edit to that file ([instance/README.md](../instance/README.md)). When you change one and deploy, the page shows the new fact; nobody is asked to accept it.
- Your database URL, service keys and model key never go in the repository or in a `VITE_*` variable: those reach the browser.
- Security reports about the template go to [SECURITY.md](../SECURITY.md). Problems in your own deployment are yours to fix ([runbooks/security.md](runbooks/security.md)).

## Docker

The template ships no Docker image and no compose file. Nothing of its own needs a container: the app is a static build, the coach and the command-line tools are Node scripts, and the database and sign-in are Supabase's. An image would have to be built, pinned, bumped and tested in CI, and a compose file for a self-hosted Supabase would copy Supabase's own, which changes with every Supabase release. Use the paths that already exist:

- **A look at the app:** `npm run demo`, one Node process, no account, no Docker ([README](../README.md#try-it-in-one-command)).
- **Local development against real Postgres and Auth:** the Supabase CLI's local stack, which runs in Docker. Start it with the repository's config, which sends a code rather than a link: `npx supabase@3.6.0 start --workdir e2e/local-supabase` (the pinned version and the exact commands are in [e2e.md](e2e.md#against-a-local-supabase)). `npx supabase@3.6.0 status --workdir e2e/local-supabase -o env` prints what goes in `.env.local`: `API_URL` as `VITE_SUPABASE_URL`, `ANON_KEY` as `VITE_SUPABASE_ANON_KEY`, `DB_URL` as both `DATABASE_URL` and `DATABASE_URL_DIRECT`. Then run `npm run migrate` and enroll yourself (`node scripts/admin/people.ts enroll --email <you> --name <name>`); the email code lands in the local Mailpit.
- **CI:** the "E2E (local Supabase)" workflow starts that same stack on the runner.

**Self-hosting Supabase** with its [Docker setup](https://supabase.com/docs/guides/self-hosting/docker) instead of Supabase cloud works in principle, but it is yours to run and the template does not test it. Before you invite anyone:

- Make every setting of [the Supabase checklist](runbooks/supabase-cutover.md#settings) in the auth server's own configuration, the Before User Created hook included: the cloud dashboard does not exist there, and the stack's own mail catcher sends nothing out, so the SMTP sender is required.
- Replace `https://*.supabase.co` in the `netlify.toml` Content Security Policy with your API origin, and set `REQUIRED_ORIGINS.supabase` in `lib/headers.test.ts` to the same value, as for a custom domain ([runbooks/csp.md](runbooks/csp.md)). Another static host needs the same headers that `netlify.toml` sets.
- Give `DATABASE_URL` and `DATABASE_URL_DIRECT` a certificate the tools can verify: `DATABASE_CA` for your own CA, `DATABASE_TLS=no-verify` only as a last resort.
- Backups, upgrades and uptime of Postgres and the auth server are yours. The coach still runs from GitHub Actions and the Netlify build still migrates, so the database must be reachable from both.

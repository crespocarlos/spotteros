# Self-hosting

You run your own copy: your database, your site, your model key. Nothing talks to anyone else's deployment. Plan on an afternoon the first time.

To see the app before you create any account, run `npm run demo` after `npm ci`: the app on your machine, signed in, with a fallback block and some history, and no network ([README](../README.md#try-it-in-one-command)).

## You need

| Service | For | Cost |
|---|---|---|
| [Supabase](https://supabase.com) | the database and sign-in | free tier is enough to start |
| [Netlify](https://www.netlify.com) | serving the app (static build) | free tier is enough to start |
| A model provider ([Anthropic](https://console.anthropic.com) by default) | the model that writes each plan | **you pay per call; set a spend limit first** |
| [Google Cloud](https://console.cloud.google.com) (optional) | "Sign in with Google"; the email code works without it (leave `VITE_GOOGLE_CLIENT_ID` unset: [auth.md](auth.md#google-sign-in-is-optional)) | free |
| GitHub | the Actions that run the coach, the smoke check and the backup | free for a private repository within the monthly minutes |

**Bring your own key.** The project ships no model key and no shared account. The coach calls your provider with your key (`COACH_API_KEY`): Anthropic by default, or any server that speaks the OpenAI protocol (`COACH_PROVIDER`, [coach.md](coach.md) "Other providers"). People you invite send their training answers and notes to that provider through your account, and the privacy notice must name it (it names Anthropic today). `npm run coach:run -- --user <person> --fallback-only` writes a plainer plan with no model call. The scheduled **Generate Training Blocks** workflow has no such mode: without the key the run fails and opens an alert issue.

## Steps

1. **Copy the project.** Use this repository as a template (or fork it) and clone your copy. Later changes: [Updating from the template](#updating-from-the-template). A **private** repository is recommended (GitHub keeps a fork of a public repository public, so use the template for a private copy). On a public repository anyone can read the Actions logs and job summaries of the block run and the alert issues, and download the backup artifacts: encrypted, but still a copy of your database. `npm run doctor` warns about a public repository, and `--strict` turns that warning, like every other, into a failure.
2. **Name it.** `cp instance/spotter.config.example.json instance/spotter.config.json`, then edit `brand.name` and `brand.shortName` ([instance/README.md](../instance/README.md)). Keep that file in your own repository.
3. **Supabase.** Create a project, enable the Email provider (and Google, only if you offer Google sign-in), set the Email OTP length, and collect the URL, the anon key and the two database URLs. [runbooks/supabase-cutover.md](runbooks/supabase-cutover.md) lists every setting.
4. **Netlify.** Connect your repository. `netlify.toml` holds the build command (build, then migrate; Netlify publishes only when both succeed). Set the variables from the table in [AGENTS.md](../AGENTS.md#environment-variables) (`DATABASE_URL_DIRECT`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SUPPORT_EMAIL`, `VITE_OTP_LENGTH`, and `VITE_GOOGLE_CLIENT_ID` only for Google sign-in). `netlify.toml` needs no edit for a hosted Supabase project: `https://*.supabase.co` in the `connect-src` directive already covers it. Only a custom Supabase domain replaces that origin: [runbooks/csp.md](runbooks/csp.md).
5. **GitHub.** Add the secrets `COACH_API_KEY` and `DATABASE_URL` (the transaction pooler URL), and the variables from [runbooks/launch.md](runbooks/launch.md). Scheduled workflows stay off until you set the repository variable `ENABLE_SCHEDULED` to `true`. Set it last, once a manual run of **Generate Training Blocks** with `dry_run` works.
6. **Check.** `npm run doctor -- --prod --strict` must pass before you invite anyone. It runs the build's own checks on `instance/spotter.config.json` (a colour the build would refuse is named with its contrast ratio, the floor and the nearest colour that passes) and checks the variables of `.env.production`. With the [GitHub CLI](https://cli.github.com) signed in (`gh auth login`) it also reads your repository's settings and the names of its secrets and variables, never their values. A secret a workflow needs and lacks, a missing `production` or `backup` environment, a public repository and Issues switched off (the alert issues would go nowhere) are warnings, and so is GitHub left unchecked (no `gh`, signed out, or an `origin` that is not your GitHub copy). `--strict` turns every warning into a failure. It cannot see Netlify: it lists the variables to check there by hand.
7. **Invite yourself.** `node scripts/admin/invite.ts create --name "Your Name" --prod`, sign in, enter the code, finish onboarding. [runbooks/launch.md](runbooks/launch.md) has the full first-time checklist, including the backup and the restore drill.

The command-line tools (`migrate`, `coach:*`, `doctor`, the admin scripts) read their variables from a file at the repository root: `.env.local` by default, for a local or development database and key, and `.env.production` only when the command carries `--prod`. Copy `.env.example` to the one you need. A variable set in the shell wins over both, and a plain `.env` stops every command until you rename it. `migrate` also asks for `--yes` before it writes to a database that is not on your machine. Workflows, triggers and the secrets each needs: [runbooks/README.md](runbooks/README.md). Dev server, tests and the size budget: [toolchain.md](toolchain.md).

## Operating it

The commands below act on the database of `.env.local`. Add `--prod` to act on production (`.env.production`).

### Invite a person

```bash
node scripts/admin/invite.ts create --name "Mia Costa"    # prints a one-use code once; send it privately
```

The person signs in, taps **Have an invite code?** on the "isn't on the list" screen and enters the code. `invite.ts list|revoke`, `release.ts` (a stuck account), `purge.ts` (finish a deletion) and the Supabase settings that bound abuse: [runbooks/security.md](runbooks/security.md).

### Enroll a person by hand

`<person>` is an id, the first 8 or more hex characters of one, or an email.

```bash
node scripts/admin/people.ts enroll --email <email> --name <name>          # the id is bound when they first sign in
node scripts/admin/people.ts list --all                                    # everyone on the list, with short ids
npm run coach:run -- --user <person>                                       # first block (--dry-run to preview)
node scripts/admin/people.ts remove --user <person> [--yes]                # a dry run without --yes
node scripts/admin/people.ts set-email --user <person> --email <new> [--yes]
```

The person signs in with an email code (or Google, when offered) using that email, then completes onboarding. States and steps: [runbooks/people.md](runbooks/people.md). `set-email` trims and lower-cases the address. Data stays attached when the person keeps the same Supabase account; the command warns, with the fix, when a different account would be refused.

### Block cycle

A GitHub Action runs daily and generates a block only for people whose schedule has expired or ends tomorrow. `npm run coach:run -- --all-expired` saves each plan in one transaction: the new block is live at once and the old one is archived.

Run it by hand under **Actions, Generate Training Blocks, Run workflow** (`dry_run` saves nothing; `user` limits it to one person), or locally with `npm run coach:run -- --user <person> --dry-run`.

When anyone failed, was skipped, got a fallback plan or has no block, the run opens or updates one GitHub issue (label `coach-run`, short ids only): [runbooks/model-down.md](runbooks/model-down.md).

### Routine operations

- **Migrations** run in every Netlify production build, after the frontend is built and before it is published. **Actions, Migrate Database** runs the same runner earlier, behind the `production` environment's approval. Expand-only rule: [runbooks/migrations.md](runbooks/migrations.md).
- **Backups:** every Sunday an `age`-encrypted `pg_dump` is kept for 30 days as a workflow artifact. Restore with your offline private key ([runbooks/restore.md](runbooks/restore.md); the restore drill is still to be done).
- **Smoke check:** daily ([runbooks/smoke.md](runbooks/smoke.md)).
- **Errors:** people see a reload screen with the support address; the report reaches `node scripts/admin/errors.ts list` ([runbooks/errors.md](runbooks/errors.md)).
- **Releases** are tags with a [CHANGELOG.md](../CHANGELOG.md) entry ([runbooks/releases.md](runbooks/releases.md)). Repository settings to switch on: [runbooks/github-settings.md](runbooks/github-settings.md).
- Row-level security: [rls.md](rls.md). Headers and CSP: [runbooks/csp.md](runbooks/csp.md). Exercise bank: [coach.md](coach.md), "Reference data: exercise bank".
- The privacy notice and medical disclaimer are public at `#/privacy`. People export and delete their data from Settings.

## Updating from the template

```bash
npm run upstream:link              # once: adds the git remote "upstream" (the template's GitHub address, or pass your own)
npm run upgrade                    # fetches and previews the latest release: changelog since your version, required actions, new migrations, what runs with your secrets; changes nothing
npm run upgrade -- --apply         # merges that release tag (a merge commit; on a conflict it lists the files and how to abort) and records it
npm ci && npm run doctor && npm test    # then push; your build applies any new migrations before the frontend deploys
```

- **The target** is the template's newest release tag (`vX.Y.Z` on its `main`). `--to v1.2.0` picks another release; `--to main` takes the unreleased `main` too. A tag older than the version you are on, or one the template does not have, is refused before anything is merged.
- **The version you are on** is `instance/template-version`: `--apply` (and `--bridge --yes`) writes it in the merge commit, as the tag (`v1.2.0`) or, for `--to main`, the latest release plus the commits after it (`v1.2.0-3-gabc1234`). The template's `.gitignore` lists it and the tool adds it with `-f`, so it is yours and never conflicts. It is read from your last commit, never from the working tree. Without it, the newest template release in your history counts; with neither, every release's notes are shown. The template's tags are fetched into `refs/upstream-tags/` (`git log upstream-tags/v1.2.0`), apart from your own tags, so a tag of yours never counts as a release or blocks the fetch.
- **The changelog** sections after your version up to the target are printed in the preview. A line that starts with "Required action" stops `--apply` before it merges and is listed again at the end. Do the ones marked "before you merge", plan the others, then run `npm run upgrade -- --apply --ack-required`.
- **Your overlays** (`instance/exercises.json`, `instance/equipment.json`) are checked against the release's lists before `--apply` merges: if the release now ships an id or key you add, or drops one you override, the upgrade stops and names the entry. Give your entry another id or key, or, when the template now ships the same exercise, move your fields under `override` (history logged under an id stays with that id).
- Your `instance/spotter.config.json` is not part of the template, so it never conflicts. Everything else you changed can.
- **A repository made with "Use this template"** (or from a history-free copy) shares no history with the template, so a plain merge conflicts on every file. Run `npm run upgrade -- --bridge` once, right after you create it. It lists how many files differ from the template and, with `--yes`, records the template's `main` (what "Use this template" copies; `--to <tag>` if you made the repository from that release) as merged and keeps every file of yours. Anything the template has and you lack at that moment is never merged later, and a later template edit to a file you removed conflicts, so bridge early and on the branch you deploy from. Never bridge twice: if `upgrade` says there is no shared history after you bridged, the template rewrote its history. Read `git log upstream/main` and merge by hand. A fork shares history and needs no bridge.
- **Everything you merge runs with a secret or with your people's data**, not only a few files: link only a template you trust. The preview groups every changed file by where it runs and what it can read there: `npm ci` and `npm run` (dependency install scripts, the `prepare` hook, the package scripts; your shell and env files, GitHub Actions, the Netlify build), workflows (which repository secrets each job gets), the Netlify build (`DATABASE_URL_DIRECT`, the database owner), migrations (run as the database owner), the coach and command-line tools (`COACH_API_KEY` and `DATABASE_URL` in Actions, your env files locally), the app (people's sessions in their browsers), your coding agent's instructions (`AGENTS.md`, `CLAUDE.md`, `.claude/`, `.cursor/`, `.github/*instructions*`: it runs with your shell and env files) and `.gitignore` (what keeps your env files out of commits). Only the other docs are counted apart; a file no rule places is listed by name as "unclassified". Read the diffs, most dangerous first, before `--apply`: `git diff HEAD...upstream-tags/<tag> -- <file>`. The tool refuses a shallow clone.
- If the preview warns that the template changed a migration you already have, read the diff before you merge.
- **Renamed variables.** The preview also lists the variables and secrets those releases renamed, newly require or no longer read (the template's `scripts/upgrade-notes.json`). After the merge, `npm run doctor` warns when one is still set under its old name and missing under the new one, in your env file or as a GitHub secret or variable: `github secret COACH_API_KEY: missing; you still have the secret ANTHROPIC_API_KEY (renamed to COACH_API_KEY in v0.2.0, ...)`, with the fix. It also warns when a newly required one is missing. `--strict` fails on either. It cannot see Netlify: it names any Netlify rename or required name to check there by hand.
- `npm run doctor` lists what is missing in your setup, here and on GitHub. It prints names, never values.
- Keeping a deployment in step: [maintaining-a-downstream.md](maintaining-a-downstream.md).

## You are the operator

- Running this for friends makes you the data controller: what the app holds and where, and what you must decide (contact, retention, backups, export, deletion, your processors' DPAs), is on one page: [you-are-the-controller.md](you-are-the-controller.md).
- The privacy notice and terms in `frontend/src/content/privacy.ts` are a **draft template**, not legal advice. Review every sentence against how you run the app ([privacy-review.md](privacy-review.md)) before you invite anyone. The facts about your deployment (who runs it, the model company, the host, your backups) are the `operator` object of `instance/spotter.config.json`, so stating them needs no edit to that file ([instance/README.md](../instance/README.md)). When you change one and deploy, people are asked to accept the notice again.
- Your database URL, service keys and model key never go in the repository or in a `VITE_*` variable: those reach the browser.
- Security reports about the template go to [SECURITY.md](../SECURITY.md). Problems in your own deployment are yours to fix ([runbooks/security.md](runbooks/security.md)).

## Docker

The template ships no Docker image and no compose file. Nothing of its own needs a container: the app is a static build, the coach and the command-line tools are Node scripts, and the database and sign-in are Supabase's. An image would have to be built, pinned, bumped and tested in CI, and a compose file for a self-hosted Supabase would copy Supabase's own, which changes with every Supabase release. Use the paths that already exist:

- **A look at the app:** `npm run demo`, one Node process, no account, no Docker ([README](../README.md#try-it-in-one-command)).
- **Local development against real Postgres and Auth:** the Supabase CLI's local stack, which runs in Docker. Start it with the repository's config, which sends a code rather than a link: `npx supabase@3.6.0 start --workdir e2e/local-supabase` (the pinned version and the exact commands are in [e2e.md](e2e.md#against-a-local-supabase)). `npx supabase@3.6.0 status --workdir e2e/local-supabase -o env` prints what goes in `.env.local`: `API_URL` as `VITE_SUPABASE_URL`, `ANON_KEY` as `VITE_SUPABASE_ANON_KEY`, `DB_URL` as both `DATABASE_URL` and `DATABASE_URL_DIRECT`. Then run `npm run migrate` and enroll yourself (`node scripts/admin/people.ts enroll --email <you> --name <name>`); the email code lands in the local Mailpit.
- **CI:** the "E2E (local Supabase)" workflow starts that same stack on the runner.

**Self-hosting Supabase** with its [Docker setup](https://supabase.com/docs/guides/self-hosting/docker) instead of Supabase cloud works in principle, but it is yours to run and the template does not test it. Before you invite anyone:

- Configure what the dashboard sets for you on the cloud ([runbooks/supabase-cutover.md](runbooks/supabase-cutover.md)): "Confirm email" on, an email template with `{{ .Token }}`, the OTP length equal to `VITE_OTP_LENGTH`, and an SMTP sender (the stack's own mail catcher sends nothing out).
- Turn on the **Before User Created** hook (`public.hook_before_user_created`, [auth.md](auth.md)) in the auth server's settings. Without it anyone with the anon key can create accounts, and `npm run doctor` cannot see it.
- Replace `https://*.supabase.co` in the `netlify.toml` Content Security Policy with your API origin, and set `REQUIRED_ORIGINS.supabase` in `lib/headers.test.ts` to the same value, as for a custom domain ([runbooks/csp.md](runbooks/csp.md)). Another static host needs the same headers that `netlify.toml` sets.
- Give `DATABASE_URL` and `DATABASE_URL_DIRECT` a certificate the tools can verify: `DATABASE_CA` for your own CA, `DATABASE_TLS=no-verify` only as a last resort.
- Backups, upgrades and uptime of Postgres and the auth server are yours. The coach still runs from GitHub Actions and the Netlify build still migrates, so the database must be reachable from both.

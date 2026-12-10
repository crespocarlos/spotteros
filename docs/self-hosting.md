# Self-hosting

You run your own copy: your database, your site, your model key. Nothing talks to anyone else's deployment. Plan on an afternoon the first time.

## You need

| Service | For | Cost |
|---|---|---|
| [Supabase](https://supabase.com) | the database and sign-in | free tier is enough to start |
| [Netlify](https://www.netlify.com) | serving the app (static build) | free tier is enough to start |
| A model provider ([Anthropic](https://console.anthropic.com) by default) | the model that writes each plan | **you pay per call; set a spend limit first** |
| [Google Cloud](https://console.cloud.google.com) (optional) | "Sign in with Google"; the email code works without it | free |
| GitHub | the Actions that run the coach, the smoke check and the backup | free for a private repository within the monthly minutes |

**Bring your own key.** The project ships no model key and no shared account. The coach calls your model provider with your key (`COACH_API_KEY`): Anthropic by default, or any server that speaks the OpenAI protocol (`COACH_PROVIDER`, [coach.md](coach.md) "Other providers"). The people you invite send their training answers and notes to that provider through your account, and the privacy notice must name it (it names Anthropic today). One plan per person per month is the normal load. `npm run coach:run -- --user <person> --fallback-only` writes a plainer plan with no model call. The scheduled **Generate Monthly Workout** workflow has no such mode: without the key the run fails and opens an alert issue.

## Steps

1. **Copy the project.** Use this repository as a template (or fork it) and clone your copy. To take later changes, see [Updating from the template](#updating-from-the-template).
2. **Name it.** `cp instance/spotter.config.example.json instance/spotter.config.json`, then edit `brand.name` and `brand.shortName` ([instance/README.md](../instance/README.md)). Keep that file in your own repository.
3. **Supabase.** Create a project, enable the Google and Email providers, set the Email OTP length, and collect the URL, the anon key and the two database URLs. [runbooks/supabase-cutover.md](runbooks/supabase-cutover.md) lists every setting.
4. **Netlify.** Connect your repository. The build command is in `netlify.toml`: it migrates the database, then builds. Set the variables from the table in [AGENTS.md](../AGENTS.md) (`DATABASE_URL_DIRECT`, the three `VITE_*` values, `VITE_SUPPORT_EMAIL`, `VITE_OTP_LENGTH`). In `netlify.toml`, change the Supabase origin in the `connect-src` directive to yours: [runbooks/csp.md](runbooks/csp.md).
5. **GitHub.** Add the secrets `COACH_API_KEY` (your model key) and `DATABASE_URL` (the transaction pooler URL), and the variables from [runbooks/launch.md](runbooks/launch.md). Scheduled workflows stay off until you set the repository variable `ENABLE_SCHEDULED` to `true`. Do that last, once a manual run of **Generate Monthly Workout** with `dry_run` works.
6. **Invite yourself.** `node scripts/admin/invite.ts create --name "Your Name"`, sign in, enter the code, finish onboarding. [runbooks/launch.md](runbooks/launch.md) has the full first-time checklist, including the backup and the restore drill.

## Environment variables

Set these in `.env` at the repository root (the repository's own `.env` is production: see the [README](../README.md)).

```text
COACH_API_KEY
DATABASE_URL              # Supabase Postgres, transaction pooler (port 6543)
DATABASE_URL_DIRECT       # session pooler (port 5432, IPv4): migrations; also a Netlify variable (the build migrates)
DATABASE_CA               # optional: Supabase CA (PEM), verifies the server certificate
VITE_SUPABASE_URL         # frontend build
VITE_SUPABASE_ANON_KEY    # frontend build
VITE_GOOGLE_CLIENT_ID     # frontend build
VITE_SUPPORT_EMAIL        # LAUNCH-BLOCKING, frontend build: the address on the privacy page, the "Email support" links and the crash screen; unset, the build warns and those are missing
VITE_OTP_LENGTH           # LAUNCH-BLOCKING, frontend build: digits of the emailed code; must equal Supabase's Email OTP length (default 6)
COACH_MAX_USERS_PER_RUN   # optional: the monthly run refuses to start above this many people (default 25)
COACH_BLOCK_WEEKS         # optional: weeks per training block, 2 to 8 (default 4; repository variable for the Action)
BACKUP_DATABASE_URL       # secret of the weekly backup, in the GitHub environment `backup`: the session pooler URL, no sslmode=
BACKUP_AGE_PUBLIC_KEY     # GitHub secret: your age PUBLIC key; the private key stays offline (runbooks/restore.md)
```

Workflows, triggers and the secrets each needs: [runbooks/README.md](runbooks/README.md). Sign-in needs the Google and Email providers: [auth.md](auth.md).

## Local development

```bash
npm run dev                    # frontend dev server, :5173
npm run build -w frontend      # builds to frontend/dist/
npm run check:budget           # after a build: initial JS at most 90 kB gzip, precache at most 400 KiB
npm run check                  # Biome lint and format, every package
npm run knip                   # unused files, exports and dependencies
npm test                       # every suite, the component tests and the typecheck (no database or key)
```

Toolchain, CI jobs, budgets and the expand-only migration rule: [toolchain.md](toolchain.md).

## Operating it

### Invite a person

```bash
node scripts/admin/invite.ts create --name "Mia Costa"    # prints a one-use code once; send it privately
```

The person signs in, taps **Have an invite code?** on the "isn't on the list" screen and enters the code. They land on onboarding. `invite.ts list|revoke`, `release.ts` (a stuck account), `purge.ts` (finish a deletion) and the Supabase dashboard settings that bound abuse: [runbooks/security.md](runbooks/security.md).

### Enroll a person by hand

```bash
# 1. Add the user record (the id is bound when they first sign in)
python3 scripts/admin/enroll_user.py enroll --email <email> --name <name>

# 2. The person signs in with Google or an email code using that email.
#    Their id is bound on the first request.

# 3. Generate the first block (Node 22.18+; add --dry-run to preview)
npm run coach:run -- --user <person>
```

On first login: `OnboardingForm` (equipment, goals, health preferences), then preferences are saved, the block is generated and the app loads. Steps and states: [runbooks/enrollment.md](runbooks/enrollment.md).

`<person>` is an id, the first 8 or more hex characters of one, or an email.

```bash
python3 scripts/admin/enroll_user.py remove --user <person>
python3 scripts/admin/enroll_user.py set-email --user <person> --email <new>
```

`set-email` trims and lower-cases the address. Data stays attached when the person keeps the same Supabase account. The command warns, with the fix, when a different account would be refused.

### Monthly cycle

A GitHub Action runs daily and generates a block only for people whose schedule has expired or ends tomorrow (repository secrets `COACH_API_KEY` and `DATABASE_URL`).

`npm run coach:run -- --all-expired` builds each plan with the coach (`coach/`), converts it to the schedule the app reads and saves it in one transaction. The new block is live at once and the old one is archived. A person whose old history was not imported with `npm run backfill:blocks -- --user <person> --dir <folder>` is refused until it is.

To run it by hand: **Actions, Generate Monthly Workout, Run workflow** (tick `dry_run` to save nothing, or fill `user` for one person). Locally (Node 22.18+):

```bash
npm run coach:run -- --user <person> --dry-run   # preview
npm run coach:run -- --user <person>
```

When anyone failed, was skipped, got a fallback plan or has no block, the run opens or updates one GitHub issue (label `coach-run`, short ids only): [runbooks/model-down.md](runbooks/model-down.md).

### Routine operations

- **Migrations** run in every Netlify production build, before the frontend is built. **Actions, Migrate Database** runs the same runner earlier, behind the `production` environment's approval. Expand, deploy, contract: [runbooks/migrations.md](runbooks/migrations.md).
- **Backups:** every Sunday an `age`-encrypted `pg_dump` is kept for 30 days as a workflow artifact. Restore with your offline private key ([runbooks/restore.md](runbooks/restore.md); the restore drill is still to be done).
- **Smoke check:** daily, `scripts/smoke.ts` confirms the live Data API refuses `anon` and the JWKS has a key ([runbooks/smoke.md](runbooks/smoke.md)).
- **Errors:** when the app breaks, people see a reload screen with the support address and a short report reaches `node scripts/admin/errors.ts list` ([runbooks/errors.md](runbooks/errors.md)).
- **Releases** are tags with a [CHANGELOG.md](../CHANGELOG.md) entry ([runbooks/releases.md](runbooks/releases.md)). Repository settings to switch on (branch protection, secret scanning): [runbooks/github-settings.md](runbooks/github-settings.md).

### Migrations

```bash
npm run migrate           # = node db/migrate.ts: applies all pending migrations (idempotent; DATABASE_URL_DIRECT)
```

Files live in `db/migrations/NNN_description.sql` and apply in filename order. Never edit an applied migration: add a new one. From `005` on a migration must be expand-only (no `DROP`, `RENAME`, type change or `NOT NULL` without a default unless it says `-- approved-destructive: <reason>`), because the Netlify build migrates before the new frontend is live. After a schema change run `npm run gen:types`.

### Row-level security

The app reads and writes Supabase directly with the signed-in person's token. Postgres enforces who sees and changes what: policies keyed to `auth.uid()`, a column-level grant for the effort rating, and SQL functions for enrollment and the profile. `npm run test:db` proves it on an in-process Postgres: isolation between two people, `anon` refused everywhere, RLS on every table, a fixed `search_path` on every function. Design, policy table, rollout and rollback: [rls.md](rls.md). In short: run `node db/migrate.ts`, check the Data API with the anon key, deploy the frontend. To roll back, revert the frontend merge.

### Headers, privacy, reference data

- Response headers (an enforcing Content-Security-Policy, HSTS, no-sniff, referrer and permissions policies, cache rules) are in `netlify.toml`. The post-deploy checklist: [runbooks/csp.md](runbooks/csp.md).
- The privacy notice and medical disclaimer are public at `#/privacy`. People export and delete their data from Settings.
- `data/exercises.json` is the curated exercise bank. Rules, vocabulary and validation (`npm run validate:exercises`, `npm run test:scripts`): [coach.md](coach.md), "Reference data: exercise bank".
- Moving from Turso is history only: [runbooks/turso-cutover.md](runbooks/turso-cutover.md) (the copy script is deleted, it addressed rows by the dropped `slug`).

## Updating from the template

```bash
npm run upstream:link              # once: adds the git remote "upstream" (the template's GitHub address, or pass your own)
npm run upgrade                    # fetches and previews: new commits, new migrations; changes nothing
npm run upgrade -- --apply         # merges upstream/main (a merge commit; on a conflict it lists the files and how to abort)
npm ci && npm run doctor && npm test    # then push; your build applies any new migrations before the frontend deploys
```

- Your `instance/spotter.config.json` is not part of the template, so it never conflicts. Everything else you changed can.
- **A repository made with "Use this template"** (or from a history-free copy) shares no history with the template, so a plain merge conflicts on every file. Run `npm run upgrade -- --bridge` once, right after you create it. It lists how many files differ from the template and, with `--yes`, records the template's current `main` as merged and keeps every file of yours. Anything the template has and you lack at that moment is never merged later, and a later template edit to a file you removed conflicts, so bridge early and on the branch you deploy from. Never bridge twice: if `upgrade` says there is no shared history after you bridged, the template rewrote its history. Read `git log upstream/main` and merge by hand. A fork shares history and needs no bridge.
- `upstream` is code you will run with your secrets (`npm ci`, your CI, your production build). Link only a template you trust. The preview lists any changed `package.json`, workflow, `netlify.toml` or hook file: read those diffs before `--apply`. The tool follows the template's `main` branch and refuses a shallow clone.
- The routine for keeping a deployment in step (what goes to the template first, what stays in `instance/`, how to check an update before merging): [maintaining-a-downstream.md](maintaining-a-downstream.md).
- A migration is never edited after it is applied. If the preview warns that the template changed a migration you already have, read the diff before you merge.
- `npm run doctor` lists what is missing in your setup (variables, the instance config, the template remote). It prints names, never values.

## You are the operator

- The privacy notice and terms text in `frontend/src/content/privacy.ts` are a **draft template**, not legal advice. Review every sentence against how you run the app ([privacy-review.md](privacy-review.md)) before you invite anyone, and bump `TERMS_VERSION` when you change it.
- Your database URL, service keys and model key (`COACH_API_KEY`) never go in the repository or in a `VITE_*` variable: those reach the browser.
- Security reports about the template go to this repository's private reporting ([SECURITY.md](../SECURITY.md)). Problems in your own deployment are yours to fix ([runbooks/security.md](runbooks/security.md)).

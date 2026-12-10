# SpotterOS

A personal trainer AI agent powered by Claude. It generates a new 30-day training block every cycle from your history, preferences and session feedback, and serves it as a PWA (Vite + Preact). You host your own copy: your Supabase project, your Netlify site, your Anthropic key.

> **Bring your own key.** The plans are written by Anthropic's Claude, and this project ships no key. You create an [Anthropic API key](https://console.anthropic.com/), add it as the `ANTHROPIC_API_KEY` secret, and you pay Anthropic for the calls (one plan per person per month). Without a key only a manual run with the deterministic fallback planner (`coach:run -- --fallback-only`) works, with no model call; the scheduled workflow needs the key. Set a spend limit in the Anthropic console before you invite anyone.

**Self-hosting? Start with [docs/self-hosting.md](docs/self-hosting.md); how the pieces fit is in [docs/architecture.md](docs/architecture.md).** The name shown in the app is your own: copy `instance/spotter.config.example.json` to `instance/spotter.config.json` and edit it ([instance/README.md](instance/README.md)). Launching or running a deployment as its owner: [docs/runbooks/launch.md](docs/runbooks/launch.md).

## Quickstart (from a clean clone)

```bash
git clone <this repository> && cd spotteros
nvm use                        # Node 22.18 or newer (.nvmrc)
npm ci                         # installs every package (one npm workspace, `frontend`)
npm test                       # every suite, the component tests and the typecheck: needs no database, key or .env
cp .env.example .env           # then fill the three VITE_* lines (below) to run the app against your own Supabase project
npm run dev                    # http://localhost:5173
```

`npm test` and `npm run build -w frontend` work without a `.env`; the app itself needs a Supabase project (see [docs/runbooks/supabase-cutover.md](docs/runbooks/supabase-cutover.md)) and, for plans, `ANTHROPIC_API_KEY`. The repository's `.env` is the **production** configuration: never run `npm run migrate`, `coach:run` or the admin scripts with it unless you mean to change production (`CEBOLA_NO_DOTENV=1` makes every command ignore it).

## Stack

| Layer | Technology |
|-------|------------|
| AI | Anthropic Claude |
| Frontend | Vite + Preact + TypeScript + Tailwind CSS v4 |
| PWA | `vite-plugin-pwa` — service worker, offline support |
| Auth | Supabase Auth (Google or an email code) |
| Data access | `@supabase/auth-js` and `@supabase/postgrest-js` straight from the app (`frontend/src/supabase.ts`), under row-level security (`db/migrations/`), plus the SQL functions `enrollment()` and `save_profile()` |
| Database | Postgres on Supabase |
| Deployment | Netlify (production branch only) |

## Local development

```bash
nvm use                        # Node 22.18 or newer (.nvmrc); it runs the TypeScript files directly
npm ci                         # one install for every package (npm workspaces)
npm run dev                    # frontend dev server, :5173
npm run build -w frontend      # → frontend/dist/
npm run check:budget           # after a build: initial JS at most 90 kB gzip, precache at most 400 KiB
npm run check                  # Biome lint + format, every package
npm run knip                   # unused files, exports and dependencies
npm test                       # every suite, the component tests and the typecheck (needs no database or key)
```

The toolchain, CI jobs, budgets and the expand-only migration rule are described in [docs/toolchain.md](docs/toolchain.md).

Required env vars (`.env` in repo root):
```
ANTHROPIC_API_KEY
DATABASE_URL              # Supabase Postgres, transaction pooler (port 6543)
DATABASE_URL_DIRECT       # session pooler (port 5432, IPv4): migrations; also a Netlify variable (the build migrates)
DATABASE_CA               # optional: Supabase CA (PEM), verifies the server certificate
VITE_SUPABASE_URL         # frontend build
VITE_SUPABASE_ANON_KEY    # frontend build
VITE_GOOGLE_CLIENT_ID     # frontend build
VITE_SUPPORT_EMAIL        # LAUNCH-BLOCKING, frontend build: the address on the privacy page, the "Email support" links and the crash screen; unset, the build warns and those are missing
VITE_OTP_LENGTH           # LAUNCH-BLOCKING, frontend build: digits of the emailed code; must equal Supabase's Email OTP length (default 6)
COACH_MAX_USERS_PER_RUN   # optional: the monthly run refuses to start above this many people (default 25)
BACKUP_DATABASE_URL       # secret of the weekly backup, in the GitHub environment `backup`: the session pooler URL, no sslmode=
BACKUP_AGE_PUBLIC_KEY     # GitHub secret: your age PUBLIC key; the private key stays offline (docs/runbooks/restore.md)
```

The GitHub workflows, their triggers and the secrets each one needs are in [docs/runbooks/README.md](docs/runbooks/README.md).

Signing in needs a Supabase project with the Google and Email providers; see [docs/auth.md](docs/auth.md) for the design and [docs/runbooks/supabase-cutover.md](docs/runbooks/supabase-cutover.md) for the project setup.

## Inviting a friend

```bash
node scripts/admin/invite.ts create --name "Mia Costa"    # prints a one-use code once; send it privately
```

The friend signs in, taps **Have an invite code?** on the "isn't on the list" screen and enters it; they land on onboarding. `invite.ts list|revoke`, releasing a stuck account (`release.ts`), finishing a deletion (`purge.ts`) and the Supabase dashboard settings that bound abuse are in [docs/runbooks/security.md](docs/runbooks/security.md).

## Enrolling a user by hand

```bash
# 1. Add the user record (the id is bound when they first sign in)
python3 scripts/admin/enroll_user.py enroll --email <email> --name <name>

# 2. The user signs in with Google or an email code using that email.
#    Their id is bound automatically on the first request.

# 3. Generate the first workout block (Node 22.18+; add --dry-run to preview)
npm run coach:run -- --user <person>
```

User flow on first login: `OnboardingForm` (equipment + goals + health prefs) → preferences saved → workout generated → app loads normally.

Steps and the onboarding states are in [docs/runbooks/enrollment.md](docs/runbooks/enrollment.md).

To remove a user: `python3 scripts/admin/enroll_user.py remove --user <person>` (`<person>` is an id, the first 8 or more hex characters of one, or an email)

To change the address someone signs in with: `python3 scripts/admin/enroll_user.py set-email --user <person> --email <new>` (trimmed and lower-cased; their data stays attached when they keep the same Supabase account, and the command warns when a different account would be refused, with the fix).

## Monthly cycle

A GitHub Action runs daily and generates a block only for people whose schedule has expired or ends tomorrow (`ANTHROPIC_API_KEY` and `DATABASE_URL` repo secrets required).

`npm run coach:run -- --all-expired` builds each plan with the coach (`coach/`), converts it to the schedule the app reads and saves it in one transaction; the new block is live at once and the old one is archived. Someone whose old history was not imported with `npm run backfill:blocks -- --user <person> --dir <folder>` is refused until it is.

To trigger manually: **Actions → Generate Monthly Workout → Run workflow** (tick `dry_run` to save nothing, or fill `user` for one person). When anyone failed, was skipped, got a fallback plan or has no block, the run opens or updates one GitHub issue (label `coach-run`, short ids only): see [docs/runbooks/model-down.md](docs/runbooks/model-down.md).

To generate locally (Node 22.18+):
```bash
npm run coach:run -- --user <person> --dry-run   # preview
npm run coach:run -- --user <person>
```

## Operations

- **Migrations** run in every Netlify production build, before the frontend is built; **Actions → Migrate Database** runs the same runner earlier, behind the `production` environment's approval. Expand, deploy, contract: [docs/runbooks/migrations.md](docs/runbooks/migrations.md).
- **Backups:** every Sunday an `age`-encrypted `pg_dump` is kept for 30 days as a workflow artifact; restore with your offline private key ([docs/runbooks/restore.md](docs/runbooks/restore.md); the restore drill is still to be done).
- **Smoke check:** daily, `scripts/smoke.ts` confirms the live Data API refuses `anon` and the JWKS has a key ([docs/runbooks/smoke.md](docs/runbooks/smoke.md)).
- **Errors:** when the app breaks people see a reload screen with the support address, and a short report reaches `node scripts/admin/errors.ts list` ([docs/runbooks/errors.md](docs/runbooks/errors.md)).
- **Releases** are tags with a [CHANGELOG.md](CHANGELOG.md) entry ([docs/runbooks/releases.md](docs/runbooks/releases.md)); the GitHub repository settings to switch on (branch protection, secret scanning) are in [docs/runbooks/github-settings.md](docs/runbooks/github-settings.md).

## Row-level security

The app reads and writes Supabase directly with the signed-in person's token; Postgres enforces who can see and change what (policies keyed to `auth.uid()`, a column-level grant for the effort rating, SQL functions for enrollment and the profile). `npm run test:db` proves it on an in-process Postgres: isolation between two people, `anon` refused everywhere, every table with RLS and every function with a fixed `search_path`. The design, the policy table and the rollout and rollback steps are in [docs/rls.md](docs/rls.md). In short: run `node db/migrate.ts`, check the Data API with the anon key, deploy the frontend; to roll back, revert the frontend merge.

## Database migrations

```bash
npm run migrate           # = node db/migrate.ts: applies all pending migrations (idempotent; DATABASE_URL_DIRECT)
```

Migration files live in `db/migrations/NNN_description.sql`, applied in filename order. Never edit an applied migration — add a new one instead. From `005` on a migration must be expand-only (no `DROP`, `RENAME`, type change or `NOT NULL` without a default unless it says `-- approved-destructive: <reason>`): the Netlify build migrates before the new frontend is live. After a schema change run `npm run gen:types`.

## Security and privacy

Response headers (an enforcing Content-Security-Policy, HSTS, no-sniff, referrer and permissions policies, cache rules) are in `netlify.toml` and explained, with the post-deploy checklist, in [docs/runbooks/csp.md](docs/runbooks/csp.md). The privacy notice and medical disclaimer are public at `#/privacy`; people can export and delete their data from Settings. Reporting a vulnerability: [SECURITY.md](SECURITY.md). Licence: MIT ([LICENSE](LICENSE), third-party licences in [THIRD_PARTY.md](THIRD_PARTY.md)).

## Reference data

`data/exercises.json` holds the curated exercise bank used for workout generation. Rules, vocabulary and the validation commands (`npm run validate:exercises`, `npm run test:scripts`) are described in [docs/coach.md](docs/coach.md) under "Reference data: exercise bank".

## Moving from Turso to Postgres

The data used to live in Turso. The one-off cutover, the row-count and checksum comparison and the rollback are in [docs/runbooks/turso-cutover.md](docs/runbooks/turso-cutover.md); the copy script has been deleted (it addressed rows by the dropped `slug`), so the runbook is history only.

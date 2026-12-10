# Migrations

Files in `db/migrations/NNN_description.sql`, applied in filename order by `db/migrate.ts`, one transaction each, recorded in `_migrations`. Never edit an applied file: add a new one.

## Expand, deploy, contract

The Netlify production build runs `npm ci && npm run migrate && npm run build -w frontend` (`netlify.toml`). The migration therefore runs **before** the new frontend is live, and a phone can keep the old build for weeks. So the database must always work for the build before it and the build after it:

1. **Expand** (a migration above `004` may only add): new tables, new nullable columns or columns with a default, new functions, `NOT VALID` constraints. `db/tests/expand-only.test.ts` rejects `DROP`, `RENAME`, a column type change and `NOT NULL` without a default unless the file says `-- approved-destructive: <reason>`.
2. **Deploy** the frontend that uses the new shape. Keep the old shape working while that build is out (for example `enrollment()` answers a superset).
3. **Contract**, in a **later release**, once no build in the wild reads the old shape (give it weeks, not hours): a new migration that drops or renames, with the `approved-destructive` line stating why it is safe. Never in the same release as the expand.

After a schema change: `npm run gen:types`, add the new table, function and grant to `EXPECTED` in `db/tests/inventory-lib.ts` (the test fails otherwise), and run `npm run test:db`.

## Rehearse on a Supabase branch

For anything that rewrites data or locks a big table, try it first: in the Supabase dashboard create a **branch** of the project (Branching), point a shell at the branch's session-pooler URL, and run `DATABASE_URL_DIRECT=<branch url> node db/migrate.ts`. Look at the result in the branch's SQL editor, run `node scripts/smoke.ts`-style checks with the branch's URL and anon key, then delete the branch. Never put the branch URL in `.env`: export it for that one command.

## Running it early: `migrate.yml`

Actions, **Migrate Database**, Run workflow. It runs **only from `main`** (the job is skipped on any other branch and the workflow has no `ref` input, so an unreviewed branch can never apply its migrations or its `npm ci` with the production secret), waits for the `production` environment's approval, then runs `node db/migrate.ts` with the environment secrets `DATABASE_URL_DIRECT` (the **session pooler** URL, port 5432: `aws-0-<region>.pooler.supabase.com:5432`; the `db.<ref>.supabase.co` host is IPv6-only and the runner cannot reach it) and `DATABASE_CA` (optional PEM, `\n` for newlines). Runs are serialised (one concurrency group, never cancelled halfway). It is idempotent: when Netlify builds afterwards it finds nothing to do. Use it to watch a migration or to put the schema ahead of a deploy. Read the diff of `main` before you approve: the approval screen shows the run, not the code.

Each migration starts with `SET LOCAL lock_timeout = '5s'`: a `ALTER TABLE` that would queue behind a long reader gives up and the build fails (and is retried) instead of stalling every query of the app behind it. **Do not deploy during the backup window (Sunday 03:30 UTC, for as long as the dump runs)**: `pg_dump` holds a lock on every table while it runs.

## When a migration fails in the Netlify build

The build stops at `npm run migrate` and **no new frontend is published**: the site keeps serving the previous deploy, which works with the database as it was. The failed migration ran in a transaction, so nothing of it was applied; earlier files in the same run stay applied (each file has its own transaction).

1. Read the build log: the error starts `applying NNN_name.sql: ...`.
2. Reproduce it locally on a scratch database: `npm run test:db` applies every migration to an in-process Postgres. A failure on real data only (a constraint the old rows break, a lock timeout) cannot be reproduced there: rehearse on a branch (above).
3. **Fix forward**: fix the file if it was never applied (it is not in `_migrations`; it is safe to edit a file that never succeeded) and push; the next build retries. If part of it ran as an earlier file, add a new migration instead.
4. If you must publish something else meanwhile, the failing migration blocks every deploy: revert the merge that added it, or run `migrate.yml` after fixing, then trigger a new deploy.
5. Never fix by editing the database by hand without writing the same change as a migration afterwards.

## This stack of pull requests, in time order

Groups 5.5, 6, 7 and 8 are stacked draft pull requests: #49 (coach quality, no migration), #50 (guidance, `006`), #51 (security, `007` to `010`) and this one (operations, `011` and `012`). Migrations `005` (sets, already on `main` with Group 5) to `012` each apply, in order, **in the first Netlify build that contains them**; `db/migrate.ts` skips what `_migrations` already lists, so a build that carries several new files applies them all, in filename order, and one that carries none says "Nothing to migrate". Everything from `005` on is expand-only, so the previous frontend keeps working while the new build is still running its migration.

A workflow with `workflow_dispatch` can only be run once its file is on `main`, and `migrate.yml` only from `main`. So `migrate.yml`, `backup.yml` and `smoke.yml` do **nothing before the operations PR merges**. The order, as it happens in time (the one-page version with checkboxes is [launch.md](launch.md)):

1. **Before merging anything**: take a manual dump of production from your laptop (`pg_dump --format=custom --no-owner --no-privileges --schema=public --schema=auth "$DATABASE_URL_DIRECT" -f ~/cebola-before-stack.dump`, keep it somewhere private) or confirm in the Supabase dashboard (Database, Backups) that a recent backup exists. Switch on **Netlify failed-deploy email notifications** (Site configuration, Notifications): a failed migrate step otherwise fails silently and the site keeps the old deploy. Create the GitHub environments and secrets ([github-settings.md](github-settings.md)).
2. **Merge #49, then #50, then #51**, each into `main` after the one before it (retarget the next to `main` when the previous merges). Each deploy migrates its own files; watch the Netlify log say `apply 006...` and so on with no error.
3. **Before merging the operations PR (`011`, `012`)**: rehearse both on a Supabase branch (above), then merge.
4. **After it merges** and Netlify has deployed: run **Backup Database** by hand (check the artifact appears and the log says the dump holds `public.sessions` and `public.allowed_users`), run **Smoke Check**, then do the first restore drill ([restore.md](restore.md)). Existing friends see the privacy-notice card once (`TERMS_VERSION`).


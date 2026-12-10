# Migrations

Files in `db/migrations/NNN_description.sql` are applied in filename order by `db/migrate.ts`, one transaction each, and recorded in `_migrations`. Never edit an applied file: add a new one.

## Expand, deploy, contract

The Netlify production build runs `npm ci && npm run migrate && npm run build -w frontend` (`netlify.toml`). The migration runs **before** the new frontend is live, and a phone can keep the old build for weeks. The database must work for the build before it and the build after it.

1. **Expand.** A migration above `004` may only add: new tables, nullable columns or columns with a default, new functions, `NOT VALID` constraints. `db/tests/expand-only.test.ts` rejects `DROP`, `RENAME`, a column type change and `NOT NULL` without a default unless the file says `-- approved-destructive: <reason>`.
2. **Deploy** the frontend that uses the new shape. Keep the old shape working meanwhile (for example `enrollment()` answers a superset).
3. **Contract**, in a **later release**, once no build in the wild reads the old shape (weeks, not hours): a new migration that drops or renames, with the `approved-destructive` line saying why it is safe. Never in the same release as the expand.

After a schema change:

1. `npm run gen:types`.
2. Add the new table, function and grant to `EXPECTED` in `db/tests/inventory-lib.ts` (the test fails otherwise).
3. `npm run test:db`.

## Rehearse on a Supabase branch

Do this for anything that rewrites data or locks a big table.

1. In the Supabase dashboard, create a **branch** of the project (Branching).
2. Run the migration against the branch's session-pooler URL:
   ```bash
   DATABASE_URL_DIRECT=<branch url> node db/migrate.ts
   ```
3. Check the result in the branch's SQL editor, and run `node scripts/smoke.ts`-style checks with the branch's URL and anon key.
4. Delete the branch.

Never put the branch URL in `.env`: export it for that one command.

## Run early with `migrate.yml`

Use it to watch a migration or to put the schema ahead of a deploy. Actions, **Migrate Database**, Run workflow.

- It runs **only from `main`**: the job is skipped on any other branch and the workflow has no `ref` input, so an unreviewed branch can never apply its migrations or its `npm ci` with the production secret.
- It waits for the `production` environment's approval. Read the diff of `main` before you approve: the approval screen shows the run, not the code.
- It runs `node db/migrate.ts` with the environment secrets `DATABASE_URL_DIRECT` and `DATABASE_CA`. `DATABASE_URL_DIRECT` is the **session pooler** URL, port 5432 (`aws-0-<region>.pooler.supabase.com:5432`); the `db.<ref>.supabase.co` host is IPv6-only and the runner cannot reach it. `DATABASE_CA` is an optional PEM with `\n` for newlines.
- Runs are serialised (one concurrency group, never cancelled halfway). It is idempotent: a later Netlify build finds nothing to do.

Each migration starts with `SET LOCAL lock_timeout = '5s'`: an `ALTER TABLE` that would queue behind a long reader gives up and the build fails (and is retried) instead of stalling every query behind it. **Do not deploy during the backup window** (Sunday 03:30 UTC, for as long as the dump runs): `pg_dump` holds a lock on every table.

## A migration fails in the Netlify build

The build stops at `npm run migrate` and **no new frontend is published**. The site keeps serving the previous deploy, which works with the database as it was. The failed migration ran in a transaction, so none of it was applied. Earlier files in the same run stay applied.

1. Read the build log. The error starts `applying NNN_name.sql: ...`.
2. Reproduce on a scratch database: `npm run test:db` applies every migration to an in-process Postgres. A failure on real data only (a constraint old rows break, a lock timeout) cannot be reproduced there: rehearse on a branch.
3. **Fix forward.** If the file never succeeded (it is not in `_migrations`), edit it and push; the next build retries. If part of it ran as an earlier file, add a new migration.
4. If you must publish something else meanwhile (the failing migration blocks every deploy), revert the merge that added it, or fix and run `migrate.yml`, then trigger a new deploy.
5. Never fix by editing the database by hand without writing the same change as a migration afterwards.

## Order for a first deploy

Each migration applies, in order, **in the first Netlify build that contains it**. `db/migrate.ts` skips what `_migrations` lists, so a build with several new files applies them all in filename order, and one with none says "Nothing to migrate". Everything from `005` on is expand-only, so the previous frontend keeps working while the new build runs its migration.

A `workflow_dispatch` workflow can only be run once its file is on `main`, and `migrate.yml` only from `main`. So `migrate.yml`, `backup.yml` and `smoke.yml` do **nothing until their files are on `main`**. The one-page version with checkboxes is [launch.md](launch.md).

1. **Before merging anything**:
   - Take a manual dump of production from your laptop, and keep it somewhere private. Or confirm in the Supabase dashboard (Database, Backups) that a recent backup exists.
     ```bash
     pg_dump --format=custom --no-owner --no-privileges --schema=public --schema=auth "$DATABASE_URL_DIRECT" -f ~/before-deploy.dump
     ```
   - Switch on **Netlify failed-deploy email notifications** (Site configuration, Notifications). Otherwise a failed migrate step fails silently and the site keeps the old deploy.
   - Create the GitHub environments and secrets ([github-settings.md](github-settings.md)).
2. **Deploy `main`.** Netlify applies the pending migrations in filename order. Watch its log say `apply 006...` and so on, with no error.
3. **Before you deploy a migration you cannot undo**, rehearse it on a Supabase branch.
4. **After Netlify has deployed:**
   - Run **Backup Database** by hand. Check the artifact appears and the log says the dump holds `public.sessions` and `public.allowed_users`.
   - Run **Smoke Check**.
   - Do the first restore drill ([restore.md](restore.md)).
   - Existing friends see the privacy-notice card once (`TERMS_VERSION`).

# Migrations

Files in `db/migrations/NNN_description.sql` are applied in filename order by `db/migrate.ts`, one transaction each, and recorded in `_migrations`. Never edit an applied file: add a new one. A first deploy: [launch.md](launch.md).

## Expand, deploy, contract

The Netlify build runs `npm ci && npm run migrate && npm run build -w frontend`. The migration runs **before** the new frontend is live, and a phone can keep the old build for weeks. The database must work for the build before and the build after.

1. **Expand.** A migration above `004` may only add: tables, nullable columns or columns with a default, functions, `NOT VALID` constraints. `db/tests/expand-only.test.ts` rejects `DROP`, `RENAME`, a column type change and `NOT NULL` without a default unless the file says `-- approved-destructive: <reason>`.
2. **Deploy** the frontend that uses the new shape. Keep the old shape working meanwhile.
3. **Contract**, in a **later release**, once no build in the wild reads the old shape (weeks, not hours): a new migration that drops or renames, with the `approved-destructive` line saying why it is safe.

After a schema change: run `npm run gen:types`, add the new table, function and grant to `EXPECTED` in `db/tests/inventory-lib.ts`, then `npm run test:db`.

Each migration starts with `SET LOCAL lock_timeout = '5s'`: an `ALTER TABLE` that would queue behind a long reader fails the build instead of stalling every query. **Do not deploy during the backup window** (Sunday 03:30 UTC, while the dump runs): `pg_dump` holds a lock on every table.

## Rehearse on a Supabase branch

For anything that rewrites data or locks a big table.

1. In the Supabase dashboard, create a branch (Branching).
2. Run the migration against the branch's session-pooler URL. Never put the branch URL in `.env`.
   ```bash
   DATABASE_URL_DIRECT=<branch url> node db/migrate.ts
   ```
3. Check the result in the branch's SQL editor and with `node scripts/smoke.ts` against the branch.
4. Delete the branch.

## Run early with `migrate.yml`

To watch a migration or put the schema ahead of a deploy: Actions, **Migrate Database**, Run workflow.

- Runs only from `main` (no `ref` input), so an unreviewed branch cannot run its migrations or `npm ci` with the production secret.
- Waits for the `production` environment's approval. Read the diff of `main` first: the approval screen shows the run, not the code.
- Uses `DATABASE_URL_DIRECT`, the **session pooler** URL, port 5432 (`aws-0-<region>.pooler.supabase.com:5432`); the `db.<ref>.supabase.co` host is IPv6-only and the runner cannot reach it. `DATABASE_CA` is an optional PEM with `\n` for newlines.
- Runs are serialised and idempotent: a later Netlify build finds nothing to do.

## A migration fails in the Netlify build

The build stops at `npm run migrate` and **no new frontend is published**; the site keeps the previous deploy. The failed migration ran in a transaction, so none of it was applied. Earlier files in the same run stay applied.

1. Read the build log. The error starts `applying NNN_name.sql: ...`.
2. Reproduce on a scratch database: `npm run test:db`. A failure only on real data (a constraint old rows break, a lock timeout) needs a branch rehearsal.
3. **Fix forward.** If the file never succeeded (not in `_migrations`), edit it and push. If part of it ran as an earlier file, add a new migration.
4. To publish something else meanwhile, revert the merge that added it, or fix and run `migrate.yml`, then trigger a new deploy.
5. Never fix by editing the database by hand without writing the same change as a migration afterwards.

# Migrations

Files in `db/migrations/NNN_description.sql` are applied in filename order by `db/migrate.ts`, one transaction each, and recorded in `_migrations`; a deployment's own follow, from `instance/migrations/` ([Your own migrations](#your-own-migrations)). Never edit an applied file: add a new one. A first deploy: [launch.md](launch.md).

`npm run migrate` reads `.env.local`, or `.env.production` with `--prod` (a variable set in the shell wins). It first prints the database host and the pending files. When the host is not this machine (`localhost`, `127.0.0.1`, `::1`) it applies them only with `--yes`, and otherwise exits 1 having written nothing; with nothing pending it exits 0 either way. Against production: `npm run migrate -- --prod` to read the plan, then `npm run migrate -- --prod --yes`.

## The schema baseline

`000_schema_v1.sql` is the whole schema in one file: tables, functions, grants, policies and the seeded equipment and guidance rows that the migrations `001_baseline.sql` to `018_terms_version_digest.sql` used to build one by one. Those 18 names are listed in `REPLACED_BY_BASELINE` in `db/migrate.ts`. What `npm run migrate` does with it depends on what the database recorded in `_migrations`:

- **None of the 18** (a fresh database): it runs the baseline, then every later migration.
- **All 18:** it does not run the baseline. It records it as applied and prints one line, `record 000_schema_v1.sql without running it: ...`, then applies the later migrations.
- **Some but not all** (a deployment that skipped a release): it stops before applying anything, with an error that names the missing files, so the build fails and the previous deploy stays live. Check what a database has with `select name from _migrations order by name`.

Before you merge this update, avoid the refusal: merge the template tag `v0.3.0` (the last release with the 18 files), deploy it so its build applies them, then take the update. `npm run upgrade` blocks until your branch has all 18.

If you already merged and the build stopped, apply the missing files from a checkout of `v0.3.0`, without touching your branch's history. Run this in your repository, against the database the build migrates (`DATABASE_URL_DIRECT` from your `.env.production` with `--prod`, or the shell):

```bash
git fetch upstream --tags
git worktree add ../spotter-v0.3.0 v0.3.0
MIGRATIONS_DIR=../spotter-v0.3.0/db/migrations node db/migrate.ts --prod --yes   # applies only the missing files
git worktree remove ../spotter-v0.3.0
```

Then deploy again: the build records `000_schema_v1.sql` without running it. The runner applies a directory that has no baseline file like any other directory, so it does not refuse the old files.

A migration of your own numbered `001` to `018` is not in `REPLACED_BY_BASELINE`: on a fresh database it runs after the baseline.

- **A generated equipment or guidance sync** (`--next` on an older release, say `017_equipment_catalog.sql`): delete it, then run `node db/gen-equipment-migration.ts --next` or `node db/gen-guidance-migration.ts --next` to write a fresh one above the highest number. Do not renumber it: its list is from when it was written, so running it again later would delete newer equipment keys or overwrite newer guidance.
- **A hand-written one:** renumber it above the highest migration. A database that applied it under the old name runs it once more, so make sure it is safe to repeat; delete it instead if the baseline already does what it does.

`npm run upgrade` warns that the template "changed migrations you already have" for the 18 deleted files: that is this change, and it is safe once your database has all 18.

New migrations start at `019`: `node db/gen-equipment-migration.ts --next` and `node db/gen-guidance-migration.ts --next` never reuse `001` to `018`.

## Your own migrations

A deployment's own schema change goes in `instance/migrations/NNN_description.sql`, numbered in its own sequence from `001`, never in `db/migrations/`: the template's next file would take the same number. `npm run migrate` (and so the Netlify build) applies every pending template migration first, then every pending one of yours, each in filename order. `_migrations` records yours as `instance/NNN_description.sql`, so `instance/001_x.sql` and the template's `001_...` never meet. The plan prints them last, marked `(this deployment's own)`.

The template never creates that folder and does not ignore it: commit your files as usual (`git add instance/migrations`). `npm run upgrade` never touches them.

Rules for your files:

- **Depend only on what your branch already has.** A template migration you merge later runs at the next deploy, after your files that are already applied. Yours may use any template table or function of the release you are on, never one a later release might add.
- **Survive the template's later changes.** Prefer `create table if not exists`, `add column if not exists`, and names the template is unlikely to take (a prefix of your own). A template release that creates the same name fails your next deploy, with nothing applied from that file.
- **Expand-only, like the template's.** `db/tests/expand-only.test.ts` checks yours too.
- **A new table needs row-level security** and, if the app reads it, a grant and a policy. List them in `instance/rls-expected.json`, never in `EXPECTED` of `db/tests/inventory-lib.ts`: the same keys, each optional (`{ "policies": ["my_notes:SELECT"], "tableGrants": ["my_notes:SELECT"], "columns": { "my_notes": { "select": "*" } } }`). It can only add: an entry on a template table or a function the template lists is refused. A function of yours that signed-in people may call also needs its arguments for the live smoke check, `"rpcArgs": { "my_fn": { "arg_name": "value" } }` (`npm run test:db` and `test:scripts` compare them with the real parameters). The access inventory test (`db/tests/inventory.test.ts`) migrates the template's files and yours and checks them against both. The Netlify build does not run it: run `npm run test:db` before you push a migration of yours.
- **The template's own tests and `npm run gen:types` see the template's schema only** (`migrate()` and `makeScratchDb` apply yours only when given `instanceDir`; `npm run migrate` passes it), so `lib/db/types.ts` never lists your tables. Type them in your own code.

**The build refuses** two files with the same number in one folder (`2 files numbered 020: 020_mine.sql, 020_theirs.sql`), and any `.sql` file not named `NNN_description.sql`, before it applies anything; the previous deploy stays live. The fix it names: in `db/migrations/`, move yours to `instance/migrations/`; in `instance/migrations/`, renumber one. When every file of such a pair is already applied (it reached the database before this check), the build only prints a warning and goes on. `npm run upgrade` runs the same checks on `db/migrations/` as the merge would leave it, and also refuses a file of yours whose name the template uses for other content. It names the fix: move a hand-written file to `instance/migrations/`; delete a generated sync (`*_guidance_sync.sql`, `*_exercise_guidance.sql`, `*_equipment_catalog.sql`) and run its `--next` again after the merge (for a same-name sync, after removing its `_migrations` row first: below).

**Moving a migration of yours out of `db/migrations/`:** `git mv db/migrations/020_mine.sql instance/migrations/001_mine.sql`. Every database that applied it records the old name, so it would run again under the new one. Either make it safe to repeat (`if not exists`), or rename its row first in each of those databases: `update _migrations set name = 'instance/001_mine.sql' where name = '020_mine.sql';`.

**The generated syncs** (`node db/gen-equipment-migration.ts --next`, `node db/gen-guidance-migration.ts --next`) make `equipment_catalog` and `exercise_guidance` equal the data files.

- **With an overlay** (`instance/equipment.json`, `instance/exercises.json`; [instance/README.md](../../instance/README.md#your-own-exercises-and-equipment)), or once one of yours exists, each writes into `instance/migrations/` (`NNN_equipment_catalog.sql`, `NNN_guidance_sync.sql`, your sequence): the whole merged list or table, not a diff, and only when it would change the table. Its header names the template sync it follows (`after 000_schema_v1.sql`).
- **How the two interact.** The template's syncs stay in `db/migrations/` and know only the template's lists: its equipment sync deletes keys it does not list, its guidance sync writes its own text over a row you override and moves every row to its version. On a fresh database the template's files run first and your latest sync last, so the result is the merged list. On your existing database a template sync that arrives with an upgrade runs after yours. So after an upgrade that brings one, run `--next` again before the deploy: the template's file moved, so it writes a new sync of yours, and the deploy applies the template's file then yours. `npm run upgrade` prints that reminder when the merge brings such a file. Until the new sync exists, `npm run migrate` refuses before applying anything (`catalogSyncProblems` in `db/catalog-sync.ts`; `node db/catalog-sync.ts` runs the check alone), so the Netlify build fails before it publishes; `npm run doctor` warns (`--strict` fails) and `npm run test:db` fails. Without the guard the deploy would run on the template's lists until your next sync: a profile save with your equipment key refused, your guidance showing the template's text. `MIGRATIONS_DIR` runs skip the check.
- **Removing an overlay**: delete it and run `--next`: a sync of yours exists, so it writes one more with the template's lists.
- **Without an overlay** they write into `db/migrations/`: they are the template's. A deployment that edits `data/equipment.json` or the guidance and runs one gets a template-numbered file. When `npm run upgrade` reports the clash (a number or a name the template also uses), delete your generated file, merge, then run `--next` again: the new file is computed against the template's latest. When the template's file has **the same name** as yours, every database that applied yours records that name, so it would skip the template's: there, before the deploy, run `delete from _migrations where name = '<file>';` so the template's file runs.

`MIGRATIONS_DIR=<dir>` applies that directory alone, without `instance/migrations/` (the v0.3.0 catch-up above).

## Expand, deploy, contract

The Netlify build runs `npm ci && npm run build -w frontend && npm run migrate -- --yes`. A build that fails never migrates. Netlify publishes only after the whole command succeeds, so the migration still runs **before** the new frontend is live, and a phone can keep the old build for weeks. The database must work for the build before and the build after.

1. **Expand.** A migration may only add: tables, nullable columns or columns with a default, functions, `NOT VALID` constraints. `db/tests/expand-only.test.ts` rejects `DROP`, `RENAME`, a column type change and `NOT NULL` without a default unless the file says `-- approved-destructive: <reason>`.
2. **Deploy** the frontend that uses the new shape. Keep the old shape working meanwhile.
3. **Contract**, in a **later release**, once no build in the wild reads the old shape (weeks, not hours): a new migration that drops or renames, with the `approved-destructive` line saying why it is safe.

After a schema change: run `npm run gen:types`, add the new table, function and grant to `EXPECTED` in `db/tests/inventory-lib.ts`, then `npm run test:db`.

Each migration starts with `SET LOCAL lock_timeout = '5s'`: an `ALTER TABLE` that would queue behind a long reader fails the build instead of stalling every query. **Do not deploy during the backup window** (Sunday 03:30 UTC, while the dump runs): `pg_dump` holds a lock on every table.

## Rehearse on a Supabase branch

For anything that rewrites data or locks a big table.

1. In the Supabase dashboard, create a branch (Branching).
2. Run the migration against the branch's session-pooler URL. Never put the branch URL in an env file.
   ```bash
   DATABASE_URL_DIRECT=<branch url> node db/migrate.ts          # prints the host and the plan
   DATABASE_URL_DIRECT=<branch url> node db/migrate.ts --yes    # applies it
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

The build stops at `npm run migrate` (its last step, after the frontend built) and **no new frontend is published**; the site keeps the previous deploy. The failed migration ran in a transaction, so none of it was applied. Earlier files in the same run stay applied.

1. Read the build log. The error starts `applying NNN_name.sql: ...`.
2. Reproduce on a scratch database: `npm run test:db`. A failure only on real data (a constraint old rows break, a lock timeout) needs a branch rehearsal.
3. **Fix forward.** If the file never succeeded (not in `_migrations`), edit it and push. If part of it ran as an earlier file, add a new migration.
4. To publish something else meanwhile, revert the merge that added it, or fix and run `migrate.yml`, then trigger a new deploy.
5. Never fix by editing the database by hand without writing the same change as a migration afterwards.

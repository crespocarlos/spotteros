# Cutover from Turso to Postgres

**Historical record. The commands below no longer work.** The copy script (`scripts/admin/copy-turso-to-postgres.ts`), its test, its SQLite fixture (`scripts/admin/fixtures/`) and the `@libsql/client` dependency were deleted. The script addressed rows by `slug`, and migration `015` dropped `allowed_users.slug` and `preferences.slug` (people are identified by `allowed_users.id` now). Git history keeps them. Nothing reads `TURSO_DATABASE_URL` or `TURSO_AUTH_TOKEN` any more. The "current build" and "previous build" below are builds that still had Netlify functions.

The move was a short maintenance window for two people. Turso stayed untouched for 30 days as the rollback.

## Steps

1. **Preconditions.** Both people have signed in on the Supabase sign-in build, so every id in Turso is already a Supabase UUID (the copy refused any other id and named the table). A Supabase project exists, and `DATABASE_URL` (transaction pooler, port 6543) and `DATABASE_URL_DIRECT` (port 5432) work from your machine.
2. **Back up Turso** (a branch or a dump).
3. **Make Turso read-only, and prove it.**
   1. Create a read-only Turso token, put it in Netlify as `TURSO_AUTH_TOKEN`, and redeploy the *current* build. From then on a write fails, the app keeps a finished workout on the phone (cleared only after the server saved it), and nothing changes in Turso under the copy.
   2. Check it took effect. With that token, run one write against Turso (`turso db shell <db>` with a token, or an `INSERT` through `@libsql/client`) and expect a refusal. Log a workout from a phone and expect "Failed to save" with the workout still on screen. If either succeeds, the old token is still live: stop and fix the deploy before copying.
   3. Take a row count of every Turso table (`SELECT COUNT(*)` for the eight tables). The copy prints the same counts.
   - Not verified: the old build's `npm run migrate` also runs on that deploy and may be refused by a read-only token. If the deploy fails there, rehearse this step first.
4. **Migrate the target:** `DATABASE_URL_DIRECT=... node db/migrate.ts` (creates the eight tables with RLS on).
5. **Dry run.** The script was run with the read-only Turso token, `DATABASE_URL_DIRECT` and `--dry-run`. It validated the ids, rehearsed every insert in a transaction it rolled back, and printed counts and checksums.
6. **Copy for real**: the same run without `--dry-run`. It refused if any target table already had rows, wrote everything in one transaction, moved the identity sequences after the largest id, compared the row count and a checksum of every table with the source, and rolled everything back on a difference. **Compare the printed table**: source and target counts equal; keep the checksums.
7. **Switch the app.**
   1. Set `DATABASE_URL`, `DATABASE_URL_DIRECT` (the session pooler URL; build env, for `npm run migrate`) and, if you have it, `DATABASE_CA` in Netlify.
   2. **Before the window, trigger one manual deploy of the current build with these variables** to prove the Netlify build can reach Postgres.
   3. Deploy the new build (functions read `DATABASE_URL`).
   4. **Recount the Turso tables: the counts must equal step 3's.** A difference means a write got through while Turso was meant to be read-only: do not tell anyone it is done.
   - The copy refuses a non-empty target, so repeating it means emptying the Postgres tables first, which loses anything saved there since the switch. Export that first.
   - Remove the Turso variables from the site only after the rollback window.
8. **Check on both phones.** Sign in with Google and with an email code, open the plan, log a workout, rate its effort. With the real anon key, `GET <SUPABASE_URL>/rest/v1/allowed_users` must return an empty list or a permission error, never rows. Run the monthly workflow once by manual dispatch (its secret is now `DATABASE_URL`).

## Rollback

Possible while Turso still holds the data (30 days). Set the writable Turso token back in Netlify (`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`) and redeploy the **previous build** (the last one that talks to Turso). **Anything saved to Postgres after the cutover is not copied back.** There is no Postgres-to-Turso copy, so a workout logged in that period has to be re-entered or exported from Postgres by hand. Delete Turso only after the window.

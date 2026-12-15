# Backups and restore

Supabase keeps its own backups. The weekly job here is the **owner's** copy, independent of the Supabase account.

## What `backup.yml` does

Sundays 03:30 UTC, or on demand (Actions, **Backup Database**):

```text
pg_dump --format=custom --no-owner --no-privileges --schema=public --schema=auth <BACKUP_DATABASE_URL> | age --recipient <BACKUP_AGE_PUBLIC_KEY> --output <file>
```

The `--schema` list comes from the repository variable `BACKUP_SCHEMAS` (default `public auth`), and the `pg_dump` client's major version from `BACKUP_PG_MAJOR` (default `17`) ([../self-hosting.md](../self-hosting.md#variables)).

The encrypted file is uploaded as the artifact `db-backup-<date>` and kept for `BACKUP_RETENTION_DAYS` days (a variable of the environment `backup`, else of the repository; default 30), which must equal `operator.backups.retentionDays`, the days the notice promises. It goes through a pipe, so no unencrypted copy is written to the runner's disk (only the `pg_restore --list` table of contents is).

The job fails and opens an issue labelled `backup` when `pg_dump` fails, the dump does not list the data of `public.sessions` and `public.allowed_users`, or the output is not an `age` file or is under 10 kB.

`public` is the app's data. `auth` holds the sign-in accounts: without it every friend would have to be re-bound by `enrollment()`.

## Set up (once)

1. Make a key pair **on your own computer**:
   ```bash
   age-keygen -o ~/backup.key
   ```
   The file holds the private key (`AGE-SECRET-KEY-...`); the `Public key: age1...` line is the public one.
2. Store the **private key offline**: a password manager entry **and** a printed or USB copy elsewhere. If it is lost, every backup is unreadable. If it leaks, anyone who gets an artifact can read it. Never make it a GitHub secret.
3. Add the secrets ([github-settings.md](github-settings.md)): `BACKUP_AGE_PUBLIC_KEY`, and `BACKUP_DATABASE_URL` in the `backup` environment. That URL is the **session pooler** URL, port 5432, the same value as `DATABASE_URL_DIRECT`, without `sslmode=` (the job sets `verify-full` against the bundled Supabase root, or `DATABASE_CA` when set).
4. Check that `PG_MAJOR` in `backup.yml` (17 unless the repository variable `BACKUP_PG_MAJOR` is set) is at least your Supabase Postgres major version. If it is lower, `gh variable set BACKUP_PG_MAJOR --body <major>`.
5. **Before merging**, verify the pinned `upload-artifact` action: the SHA and version in the `uses:` line of `backup.yml`. A SHA that does not resolve fails at "Set up job" and opens no issue.
   ```bash
   gh api repos/actions/upload-artifact/git/ref/tags/<version> --jq .object.sha
   ```
   It must print the SHA of that `uses:` line.
6. Run the workflow once by hand and watch it pass. **The first run may fail on the `auth` schema** (the pooler role can be refused on it). If so, dump `public` alone (`gh variable set BACKUP_SCHEMAS --body public`) and note that accounts are afterwards restored by inviting people again.
7. The `backup-check` job in `smoke.yml` (Mondays) opens an issue when the newest `db-backup-*` artifact is older than 10 days. In a **public** repository, GitHub switches scheduled workflows off after 60 days without repository activity, which silences the block run, the backup and that check together. A private repository, which the template asks for ([self-hosting.md](../self-hosting.md), step 1, and `npm run doctor` warns on a public one), is not affected. On a public one, push something every couple of months.

## Restore

Restore into a throwaway Supabase branch or free project, **never over production**. A plain local Postgres fails on Supabase's roles and the `auth` schema.

```bash
# 1. Download the artifact (Actions, the run, Artifacts), unzip into an empty folder.
mkdir ~/restore && cd ~/restore
# 2. Decrypt. The plaintext lives only on your computer; delete it afterwards.
age --decrypt --identity ~/backup.key --output backup.dump db-backup-*.dump.age
# 3. Check it reads.
pg_restore --list backup.dump | grep -E "TABLE DATA public (sessions|allowed_users)"
# 4. Create the throwaway (Supabase dashboard, Branches, Create branch), copy its SESSION pooler string (port 5432), restore:
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "<branch session URL>" backup.dump
# 5. Look: row counts of sessions and allowed_users; Authentication, Users shows the accounts.
# 6. Delete the branch and the plaintext:
shred -u backup.dump 2>/dev/null || rm -P backup.dump
```

Messages about objects that do not exist are normal. Errors on the `auth` schema (owned by Supabase) mean you should restore only `public` (`--schema=public`) and treat accounts as re-invited.

Bringing data back into production is a decision, not a script. Restore into a scratch database, copy only the tables or rows lost (`pg_dump --table ... --data-only` from the scratch one), and record what you did in the repository. Replacing production outright is a Supabase project restore (Dashboard, Database, Backups).

## Deleted data and backups

A deleted person is gone from the live database at once, but a copy stays in each backup until it ages out: the weekly artifacts for 30 days by default (`BACKUP_RETENTION_DAYS`), Supabase's own for as long as its plan keeps them.
**Restoring an old backup brings deleted people back.** After any restore, run the deletions again. Keep a list of who asked (short id and date) in your own notes.

## Restore drill

**Not yet exercised.** Until it is done once, "the backup works" is unproven. Do it after the first successful weekly run.

- [ ] Download the latest artifact and decrypt it with the offline key. `pg_restore --list` shows the expected tables.
- [ ] Restore into a throwaway Supabase branch. Row counts of `allowed_users`, `sessions` and `schedules` match production (within the week's changes), and the accounts are listed.
- [ ] Write the date and the time it took here.
- [ ] Check that `operator.backups` in `instance/spotter.config.json` says what you keep: the privacy notice's backup sentence is built from it ([privacy-review.md](../privacy-review.md)).

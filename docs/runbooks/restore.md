# Backups and restore

Supabase keeps its own backups. This job is the **owner's** copy, independent of the Supabase account.

## What the weekly job does (`backup.yml`)

Sundays 03:30 UTC (and on demand: Actions, **Backup Database**, Run workflow) it runs
`pg_dump --format=custom --no-owner --no-privileges --schema=public --schema=auth <BACKUP_DATABASE_URL> | age --recipient <BACKUP_AGE_PUBLIC_KEY> --output <file>`
and uploads the encrypted file as the artifact `cebola-backup-<date>` for **30 days**. The dump goes through a pipe, so **no unencrypted copy is ever written to the runner's disk**; the job fails when `pg_dump` fails (`pipefail`), when the dump does not list the data of `public.sessions` and `public.allowed_users`, when the output is not an `age` file or is under 10 kB, and then opens an issue labelled `backup`. The `public` schema is the app's data; `auth` holds the sign-in accounts (without it every friend would have to sign up anew and be re-bound by `enrollment()`).

### Set-up (once)

1. Install `age` (`brew install age`) and make a key pair **on your own computer**: `age-keygen -o ~/cebola-fit-backup.key`. The file holds the private key (`AGE-SECRET-KEY-...`); the line printed as `Public key: age1...` is the public one.
2. Store the **private key offline**: a password manager entry **and** a printed or USB copy in a different place. If it is lost, every backup is unreadable; if it leaks, anyone who gets an artifact can read it. It must never be a GitHub secret.
3. Secrets: repository secret `BACKUP_AGE_PUBLIC_KEY` (the `age1...` line) and `DATABASE_CA` if you use it. **`BACKUP_DATABASE_URL` goes in a GitHub environment named `backup`** (Settings, Environments: deployment branches limited to `main`, no required reviewers; `backup.yml` runs with `environment: backup`), so no workflow file on another branch can read the owner-level URL. It is the **session pooler** URL, port 5432, the same value as `DATABASE_URL_DIRECT`, and must **not** contain `sslmode=` (the job refuses it: TLS is set from `DATABASE_CA`). Check that `PG_MAJOR` in `backup.yml` is at least your Supabase Postgres major version (Project Settings, Database).
4. **Before merging**, verify the pinned `upload-artifact` action, because a SHA that does not resolve fails at "Set up job" and no issue opens: `gh api repos/actions/upload-artifact/git/ref/tags/v4.6.2 --jq .object.sha` must print `ea165f8d65b6e75b540449e92b4886f43607fa02`.
5. Run the workflow once by hand and watch it pass. **The first run has not happened yet.** Before it encrypts, the job checks the dump: the stream is also read by `pg_restore --list` and must name the data of `public.sessions` and `public.allowed_users` (nothing unencrypted touches the disk but that table of contents); the file must be an `age` file of at least 10 kB. **The first run may fail on the `auth` schema** (the pooler role can be refused on it): then remove `--schema=auth` from `pg_dump` in the workflow and write down that accounts are afterwards restored by inviting people again.
6. A weekly job (`backup-check` in `smoke.yml`, Mondays) opens an issue when the newest `cebola-backup-*` artifact is older than 10 days. GitHub switches scheduled workflows off after 60 days without repository activity, which silences the backup and that check together: push something or open the Actions tab every couple of months.

## Restoring

The one documented path: **restore into a throwaway Supabase branch or a throwaway free project**, never over production. Restoring into a plain local Postgres fails on Supabase's roles and the `auth` schema; do not try.

```bash
# 1. Download the artifact (Actions, the run, Artifacts, cebola-backup-<date>) and unzip it into an empty folder.
mkdir ~/restore && cd ~/restore            # then put the .dump.age file here
# 2. Decrypt with the private key; the plaintext lives only on your computer. Delete it afterwards.
age --decrypt --identity ~/cebola-fit-backup.key --output backup.dump cebola-backup-*.dump.age
# 3. Check it reads: the table list.
pg_restore --list backup.dump | grep -E "TABLE DATA public (sessions|allowed_users)"
# 4. Create the throwaway: Supabase dashboard, Branches, Create branch (or a new free project). Copy its SESSION pooler
#    connection string (port 5432). Then restore into it:
pg_restore --no-owner --no-privileges --clean --if-exists --dbname "<branch session URL>" backup.dump
# 5. Look: Table editor on the branch (counts of sessions and allowed_users); Authentication, Users shows the accounts came back.
# 6. Delete the branch or project, and the plaintext:
shred -u backup.dump 2>/dev/null || rm -P backup.dump
```

`--clean --if-exists` drops what the branch already has before it recreates it; some messages about objects that do not exist are normal. Errors on the `auth` schema (its tables are owned by Supabase) mean you should restore only `public` (`--schema=public`) and treat accounts as re-invited.

Bringing data back into production is a decision, not a script: restore into a scratch database, copy only the tables or rows lost (`pg_dump --table ... --data-only` from the scratch one, loaded into production), and record in the repository what you did. A full replacement of production is a Supabase project restore (Dashboard, Database, Backups) or a new project plus the cutover steps in [supabase-cutover.md](supabase-cutover.md).

## Deleted data and backups

Someone who deletes their account is gone from the live database at once, but a copy lives in each backup until it ages out: the weekly artifacts for 30 days, Supabase's own for as long as its plan keeps them. If a person asks, say exactly that. The privacy notice's wording is a pending edit for after the drill: see [../privacy-review.md](../privacy-review.md). **Restoring an old backup brings deleted people back**: after any restore, run the deletions again (keep a list of who asked, by id (or short id) and date, in your own notes).

## The restore drill

**Not yet exercised.** Until it has been done once the promise "the backup works" is unproven. Do it after the first successful weekly run:

- [ ] Download the latest artifact, decrypt it with the offline key, `pg_restore --list` shows the expected tables.
- [ ] Restore into a throwaway Supabase branch (the command above); the row counts of `allowed_users`, `sessions` and `schedules` match production (within the week's changes) and Authentication, Users lists the accounts.
- [ ] Write the date and the time it took here, and tick the line in the program's human verification list.
- [ ] Then, and only then, edit the privacy notice's backup sentence (see the privacy checklist).

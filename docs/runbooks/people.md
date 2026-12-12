# People

Add, fix and remove people. Scripts act on the database in `.env.local`, or in `.env.production` with `--prod` ([how they read variables](../self-hosting.md#how-the-command-line-tools-read-variables); add it to every command below to act on production): read the host each prints. `--user` takes an id, its first 8 or more hex characters, or an email. Without a terminal, use the admin page ([admin.md](../admin.md)).

## Let someone in

A person must be in `allowed_users`. Usual way, an invite code: shown once, stored as a hash. Send it privately; mistyped codes count against 5 attempts an hour. Rules: [security.md](security.md).

```bash
node scripts/admin/invite.ts create --name "Mia Costa" --days 7
node scripts/admin/invite.ts list                                    # shows used
node scripts/admin/invite.ts reset-attempts --email <their address>  # locked out
node scripts/admin/invite.ts revoke <id>                             # expired or lost
```

On the sign-in screen the person presses **I have an invite code**, enters the code, then signs in with an email code (or Google, when offered) and finishes onboarding. The sign-up hook refuses an address that is neither on the list nor reserved with a code, so signing in first does not work.

By hand. They sign in later with this address, with an email code (or Google, when offered), then complete onboarding; the id is bound at that first sign-in. `enroll` writes at once (it only adds a row; there is no dry run) and exits 1 for an address that already has a row.

```bash
node scripts/admin/people.ts enroll --email <email> --name <name>
node scripts/admin/people.ts list --all       # short id, name, email, state; without --all only people who signed in and are not removed
```

`list` prints names and emails: keep its output out of issues and CI logs.

## First block

The daily run builds it. To build it now, or when someone sees "Your block isn't ready yet" or "Your current block has no workouts" ([model-down.md](model-down.md)):

```bash
npm run coach:run -- --user <person> --dry-run
npm run coach:run -- --user <person>
```

## Change an address

Updates `allowed_users.email` only, trimmed and lower-cased. Exits 1 for an unknown person or an address another row uses. Data stays attached only if the person keeps the same Supabase account; a different one gets `account_conflict` and the command names the fix below. Dry run first; `--yes` applies.

```bash
node scripts/admin/people.ts set-email --user <person> --email <new>
node scripts/admin/people.ts set-email --user <person> --email <new> --yes
```

## Stuck account

`account_conflict` ("already linked to a different sign-in method"): the row already moved to another account once. Ask them to sign in the way they did first. If they cannot, release the row: it deletes the schedule of the bound id and moves `user_id` to `previous_user_id`. Dry run first; `--yes` applies.

```bash
node scripts/admin/release.ts <person>
node scripts/admin/release.ts <person> --yes
```

The next sign-in remaps their data; the next `coach:run` writes a fresh schedule.

## Remove or erase

Remove sets `removed_at`: they see "This account has been deactivated" and the daily run skips them. Data stays. Dry run first; `--yes` applies. It deletes nothing: to delete a person's data, erase them (below).

```bash
node scripts/admin/people.ts remove --user <person>
node scripts/admin/people.ts remove --user <person> --yes
```

Undo in the Supabase SQL editor (`enroll` refuses an address that has a row):

```sql
update allowed_users set removed_at = null where id = '<full id>';
```

Erase: prefer the person's own Settings, **Delete my account**, after **Export my data** ([security.md](security.md)). If they cannot sign in, `purge.ts` is a dry run that prints the host and row counts; add `--yes` to delete. If the sign-in account survives, delete it in the Supabase dashboard (Authentication, Users).

```bash
node scripts/admin/purge.ts --email <address>
```

Backups still hold an erased person: weekly artifacts 30 days by default (`BACKUP_RETENTION_DAYS`), plus Supabase's own. After a restore, delete them again ([restore.md](restore.md)).

## `enrollment()` states

| State | Meaning |
|---|---|
| `needs_preferences` | Bound, profile not submitted |
| `preferences_holding` | Waiting for the first block |
| `active` | Schedule is current |
| `removed` | `removed_at` set |
| `unknown` | Address not enrolled: check the address you invited |

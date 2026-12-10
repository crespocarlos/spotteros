# Removal

Two different things: **taking someone off the list** (you decide) and **erasing their data** (they decide, or the law does).

## Take someone off the list

```bash
python3 scripts/admin/enroll_user.py remove --user <person>
```

It sets `removed_at`. On their next open the app shows "This account has been deactivated" with a way to write to you. Their data stays, their invite and rows are untouched, and they get no new block (the daily run skips removed people).

To undo it, run in the Supabase SQL editor (`list_users.py --all` shows the short id). There is no command: `enroll` refuses an address that already has a row. Their data is intact and the next daily run picks them up.

```sql
update allowed_users set removed_at = null where id = '<full id>';
```

## Erase a person's data

They can do it themselves: Settings, **Delete my account** (typed confirmation). It runs `delete_my_account()`: every row of every table with their `user_id`, the invite they redeemed, then their sign-in account, in one transaction. **Export my data** gives them a file first.

If they ask you instead, ask them to use Settings: it is the same code, and they see the result. When they cannot (they cannot sign in):

1. Dry run. It prints the database host, who it is and their row counts. Use `--email <address>` or the id.
   ```bash
   node scripts/admin/purge.ts --email <address>
   ```
2. If that is the right person and the right database, repeat with `--yes`.
3. If it says the sign-in account could not be deleted, finish in the Supabase dashboard: Authentication, Users, delete the user. The data is already gone.

Their error reports (`client_errors`) go with them: the delete sweep reads the catalog, so a table with a `user_id` is never missed.

Details and the first-delete checklist: [security.md](security.md).

## Backups

A deleted person remains in the weekly backup artifacts (30 days) and in Supabase's own backups until they age out. Say so when asked. **If you restore a backup, delete them again** ([restore.md](restore.md)).

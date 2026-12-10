# Removal

Two different things: **taking someone off the list** (you decide) and **erasing their data** (they decide, or the law does).

## Take someone off the list

`python3 scripts/admin/enroll_user.py remove --user <person>` sets `removed_at`. On their next open the app shows "This account has been deactivated" with a way to write to you; their data stays, they get no new block (the daily run skips removed people), and their invite and rows are untouched. There is no command to undo it (`enroll` refuses an address that already has a row). To let them back, in the Supabase SQL editor: `update allowed_users set removed_at = null where id = '<full id>';` (`list_users.py --all` shows the short id) (their data is intact and the next daily run picks them up).

## Erase a person's data

They can do it themselves: Settings, **Delete my account** (typed confirmation), which runs `delete_my_account()`: every row of every table with their `user_id`, the invite they redeemed, then their sign-in account, in one transaction. **Export my data** gives them a file first.

If they ask you instead, ask them to use Settings (it is the same code, and they see the result). When they cannot (they cannot sign in): 

1. `node scripts/admin/purge.ts --email <address>` (or the id): a **dry run** that prints the database host, who it is and their row counts.
2. If that is the right person and the right database, repeat with `--yes`.
3. If it says the sign-in account could not be deleted, finish it in the Supabase dashboard: Authentication, Users, delete the user. The data is already gone.
4. Their error reports (`client_errors`) go with them: the delete sweep reads the catalog, so a table with a `user_id` is never missed.

[security.md](security.md) has the details and the first-delete checklist.

## Backups

A deleted person remains in the weekly backup artifacts (30 days) and in Supabase's own backups until they age out. Say so when asked. **If you restore a backup, delete them again** ([restore.md](restore.md)).

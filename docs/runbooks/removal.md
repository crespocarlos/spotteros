# Removal

Two different things: **taking someone off the list** (you decide) and **erasing their data** (they decide, or the law does).

## Take someone off the list

```bash
python3 scripts/admin/enroll_user.py remove --user <person>
```

It sets `removed_at`. On their next open the app shows "This account has been deactivated". Their data and invite stay, and the daily run skips them.

To undo it, run in the Supabase SQL editor (`enroll` refuses an address that already has a row). The next daily run picks them up.

```sql
update allowed_users set removed_at = null where id = '<full id>';
```

## Erase a person's data

They can do it themselves: Settings, **Delete my account** (typed confirmation), after **Export my data**. It runs `delete_my_account()` in one transaction ([security.md](security.md)). Prefer that: it is the same code and they see the result.

When they cannot sign in:

1. Dry run. It prints the database host, who it is and their row counts.
   ```bash
   node scripts/admin/purge.ts --email <address>
   ```
2. If that is the right person and database, repeat with `--yes`.
3. If it says the sign-in account could not be deleted, delete the user in the Supabase dashboard (Authentication, Users). The data is already gone.

## Backups

A deleted person remains in the weekly backup artifacts (30 days) and in Supabase's own backups until they age out. Say so when asked. **If you restore a backup, delete them again** ([restore.md](restore.md)).

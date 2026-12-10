# Enrollment

Add, change and remove a person. Run the admin scripts with the repository `.env` pointing at the database you mean to change. It is production.

A person must be in `allowed_users` before they can use the app. Two ways in:

- **An invite code**, the usual way: [onboarding-a-friend.md](onboarding-a-friend.md), rules in [security.md](security.md).
- **By hand** (below). You add the person first; they sign in later with that address.

Every `--user` argument takes an id, the first 8 or more hex characters of it, or an email. Logs and alerts show only the 8-character short id (`list_users.py --all` maps them).

## Enroll by hand

1. Add the record. It inserts into `allowed_users` with `user_id = NULL` and prints the person's id.
   ```bash
   python3 scripts/admin/enroll_user.py enroll --email <email> --name <name>
   ```
2. The person signs in with Google or an email code, using the registered email. The first `enrollment()` call binds `user_id` and creates an empty `preferences` row ([rls.md](../rls.md), [auth.md](../auth.md)). The app shows onboarding.
3. They submit the training profile (`save_profile()` sets `onboarding_complete = 1`).
4. Generate the first block. Needs Node 22.18+, `COACH_API_KEY` and `DATABASE_URL`. Try `--dry-run` first.
   ```bash
   npm run coach:run -- --user <person>
   ```
5. `enrollment()` returns `active` and the app shows the workout UI.

## Remove or change a person

Remove. It sets `removed_at`; the person sees the deactivation message on next login. More: [removal.md](removal.md).

```bash
python3 scripts/admin/enroll_user.py remove --user <person>
```

Change the sign-in address. It updates `allowed_users.email` only, trimmed and lower-cased.

```bash
python3 scripts/admin/enroll_user.py set-email --user <person> --email <new>
```

- It exits 1 for an unknown person or an address another row already uses.
- The data stays attached only when the person keeps the same Supabase account. A **different** account has a new id; on a row already moved once it gets `409 account_conflict`, and the command prints a warning and the release command below.

Let a different Supabase account take over a row that was already moved once. One transaction: it deletes the schedule of the bound id and moves `user_id` to `previous_user_id`. Dry run unless `--yes`; it prints the database host, the person and their row counts first.

```bash
node scripts/admin/release.ts <person>
```

The next sign-in remaps their data from that previous id, and the next `coach:run` writes a fresh schedule.

## `enrollment()` states

| State | Meaning |
|---|---|
| `needs_preferences` | Bound, profile not yet submitted |
| `preferences_holding` | Profile submitted, waiting for the first block |
| `active` | Schedule exists and is current |
| `removed` | `removed_at` set |
| `unknown` | Signed in with an email that is not enrolled |

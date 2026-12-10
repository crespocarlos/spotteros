# Enrollment

How to add, change and remove a person. Run the admin scripts with the repository `.env` pointing at the database you mean to change. It is production.

A person must be in `allowed_users` before they can use the app. There are two ways in:

- **An invite code** (the usual way for a friend). `node scripts/admin/invite.ts create --name "<name>"` prints a one-use code. The friend signs in, enters it under "Have an invite code?", and is enrolled from the address they signed in with, under the name you gave and a random id. See [security.md](security.md).
- **By hand** (below). You add the person first; they sign in later with that address.

Every `--user` argument takes an id, the first 8 or more hex characters of it, or an email. Logs, run summaries and the alert issue show only the 8-character short id (`list_users.py --all` maps short ids to people).

## Enroll by hand

1. Add the record. It inserts into `allowed_users` with `user_id = NULL` and prints the person's id.
   ```bash
   python3 scripts/admin/enroll_user.py enroll --email <email> --name <name>
   ```
2. The person signs in with Google or an email code, using the registered email.
3. Binding is automatic. The first `enrollment()` call (SQL function, see [rls.md](../rls.md)) sets `user_id` in `allowed_users` and creates an empty `preferences` row ([auth.md](../auth.md)). It returns `{state: "needs_preferences"}` and the app shows `OnboardingForm`.
4. The person submits the training profile: experience, goal, days per week, session length, equipment, injuries, notes. The essentials are required; there is no skip. `save_profile()` stores it in typed columns of `preferences` and sets `onboarding_complete = 1`.
5. Generate the first block. Needs Node 22.18+, `COACH_API_KEY` and `DATABASE_URL`. Try `--dry-run` first.
   ```bash
   npm run coach:run -- --user <person>
   ```
   It saves the block in one transaction: `blocks`, `block_exercises`, `schedules`, `schedule_history` (see "Saving a block" in [coach.md](../coach.md)).
6. `enrollment()` returns `{state: "active"}` and the app shows the normal workout UI.

## Change or remove a person

Remove. It sets `removed_at`; the person sees the deactivation message on next login.

```bash
python3 scripts/admin/enroll_user.py remove --user <person>
```

Change the sign-in address. It updates `allowed_users.email` only, trimmed and lower-cased.

```bash
python3 scripts/admin/enroll_user.py set-email --user <person> --email <new>
```

- It exits 1 for an unknown person or an address another row already uses (compared after trimming and lower-casing, which the column's unique index does not do).
- The data stays attached only when the person keeps the same Supabase account (the guard finds them by `user_id` first). A **different** account has a new id. On a row that was already moved once it gets a `409 account_conflict`; the command then prints a warning and the release command below.

Let a different Supabase account take over a row that was already moved once (the `409 account_conflict` case) by releasing the old id. One transaction: it deletes the schedule of the bound id and moves `user_id` to `previous_user_id`.

```bash
node scripts/admin/release.ts <person>
```

The next sign-in remaps their data from that previous id, and the next `coach:run` writes a fresh schedule. This overwrites `previous_user_id` (the Netlify-era id the cutover rollback used, which no longer matters once Netlify Identity is off). Dry run unless `--yes`; see [security.md](security.md).

## `enrollment()` states

| State | Meaning |
|---|---|
| `needs_preferences` | UUID bound, profile not yet submitted |
| `preferences_holding` | Preferences submitted, waiting for workout generation |
| `active` | Schedule exists and is current: normal UI |
| `removed` | User removed (`removed_at` set) |
| `unknown` | Signed in with an email that is not enrolled |

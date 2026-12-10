# Enrollment runbook

How to add, change and remove a person. Run the admin scripts with the repository `.env` pointing at the database you mean to change (it is production).

Users must be in the `allowed_users` table before they can access the app. There are two ways in:

- **An invite code (the usual way for a friend).** `node scripts/admin/invite.ts create --name "<name>"` prints a one-use code; the friend signs in and enters it under "Have an invite code?" and is enrolled from the address they signed in with, and the name you gave, under a random id. See [security.md](security.md).
- **By hand** (steps 1 to 10 below): the person is added first, and signs in later with that address.

1. **Add a new user record** — `python3 scripts/admin/enroll_user.py enroll --email <email> --name <name>`
   - Inserts into `allowed_users` with `user_id = NULL` and prints the person's id; the person only needs to sign in with that email. Every later command takes `--user <id | first 8 or more hex characters of the id | email>`; logs, run summaries and the alert issue show the 8-character short id, never a name or an email (`list_users.py --all` maps short ids to people)
2. **User signs in** with Google or an email code, using the registered email
3. **Binding is automatic** — the first `enrollment()` call (SQL function, see [rls.md](../rls.md)) sets `user_id` in `allowed_users` and creates an empty `preferences` row (see [auth.md](../auth.md))
4. User logs in → `enrollment()` returns `{state: "needs_preferences"}` → app shows `OnboardingForm`
5. User submits the training profile (experience, goal, days per week, session length, equipment, injuries, notes; the essentials are required, there is no skip) → `save_profile()` saves it to typed columns of the `preferences` table and sets `onboarding_complete = 1`
6. **Generate the first workout block** — `npm run coach:run -- --user <person>` (needs Node 22.18+, `ANTHROPIC_API_KEY` and `DATABASE_URL`; try `--dry-run` first)
   - Saves the block in one transaction: `blocks`, `block_exercises`, `schedules`, `schedule_history` (see "Saving a block" in [coach.md](../coach.md))
7. `enrollment()` returns `{state: "active"}` → app renders normal workout UI
8. To remove a user — `python3 scripts/admin/enroll_user.py remove --user <person>`
   - Sets `removed_at`; user sees deactivation message on next login
9. To change the address a person signs in with — `python3 scripts/admin/enroll_user.py set-email --user <person> --email <new>`
   - Updates `allowed_users.email` only, trimmed and lower-cased. Exits 1 for an unknown person or an address another row already uses (compared after trimming and lower-casing, which the column's own unique index does not). The data stays attached only when the person keeps the same Supabase account (the guard finds them by `user_id` first); a **different** account has a new id, and on a row that was already moved once it gets a `409 account_conflict`, so the command prints a warning and the release transaction (step 10) when that applies
10. To let a different Supabase account take over a row that was already moved once (the 409 `account_conflict` case) — release the old id: `node scripts/admin/release.ts <person>` (one transaction: it deletes the schedule of the bound id and moves `user_id` to `previous_user_id`)
   - The next sign-in remaps their data from that previous id, and the next `coach:run` writes a fresh schedule. This overwrites `previous_user_id` (the Netlify-era id the cutover rollback used, which no longer matters once Netlify Identity is off)

## Onboarding state machine (`enrollment()`)

| State | Meaning |
|---|---|
| `needs_preferences` | UUID bound, profile not yet submitted |
| `preferences_holding` | Preferences submitted, waiting for workout generation |
| `active` | Schedule exists and is current — normal UI |
| `removed` | User removed (`removed_at` set) |
| `unknown` | Signed in with an email that is not enrolled |

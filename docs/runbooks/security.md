# Security runbook

Owner tasks for invites, stuck accounts, deletion and spend. Headers: [csp.md](csp.md). Sign-in and row-level security design: [../auth.md](../auth.md), [../rls.md](../rls.md). The repo `.env` is production: never run these against a database you only meant to test with.

## Invite a friend

```bash
node scripts/admin/invite.ts create --name "Mia Costa" --days 7   # prints the code ONCE; stored only as a hash
node scripts/admin/invite.ts list                                  # open, used, revoked or expired; never a code
node scripts/admin/invite.ts revoke <id>
node scripts/admin/invite.ts reset-attempts --email <address>      # clears a lockout (prints how many rows)
```

1. Send the code privately. Tell the friend to **copy and paste it, not retype it**: a mistyped code counts against the limit below.
2. The friend opens the app and signs in (Google, or an email code at an address they can read). The screen says "This email address isn't on the list". They tap **Have an invite code?** and enter it.
3. `redeem_invite` (migration `008`) consumes the code and creates their `allowed_users` row in one transaction, from the address they signed in with and the name you gave. The row gets a random id (no slug since migration `015`).
4. The next screen is onboarding. Run `npm run coach:run -- --user <person>` once they finish, or wait for the daily run.

Rules:

- A code is 128 random bits, expires (default 7 days, at most 30), works once and is never stored in the clear.
- **Failed attempts are limited per person and per mailbox.** Five in an hour from one sign-in account, or from one normalised address (lower case, `+tag` removed, dots removed for `gmail.com` and `googlemail.com`), lock that person out for the hour, even for a correct code. Throwaway accounts on one mailbox share the budget. To unlock: `reset-attempts --email <their address>`. It clears the counters for that address and for any sign-in account using it. The counter is `invite_attempts`, cleared after a day.
- **The all-people count never refuses anyone.** A global limit would let a stranger lock every invitee out with throwaway accounts. At 500 failed redemptions in an hour the database logs a WARNING (`invite_attempts: N failed redemptions in the last hour`; Supabase, Logs, Postgres).
- To withdraw an invite, `revoke` it. A code that leaked after use is harmless. If the open ones are in doubt, revoke them all and create new ones.

### Bound account creation

`shouldCreateUser` stays true on purpose: a friend must create a sign-in account **before** redeeming. The list keeps strangers out. **Account creation is bounded in the Supabase dashboard, not in the database.** If invites are the only way in, you may disable new sign-ups (Authentication, Sign In / Providers, "Allow new users to sign up") while nobody is waiting to redeem, and enable it the day you invite someone. Also:

- Authentication, Providers, Email: set a **custom SMTP** server (the built-in one is capped and shared), keep **Confirm email** on, set a short **Email OTP expiry** (for example 10 minutes) and the OTP length to `VITE_OTP_LENGTH`.
- Authentication, Rate Limits: lower "emails sent" and "sign-ins and sign-ups" per hour to the size of your circle.
- Authentication, Attack Protection: turn on **CAPTCHA** (hCaptcha or Turnstile) if strangers find the page.
- Authentication, URL Configuration: the site URL and redirect list hold only your own origin(s). Providers, Google: **Production** publishing status and only your own authorized origins.
- Authentication, Sign In / Providers: enable **Link accounts** (automatic identity linking) only if you accept that an unconfirmed address can be attached to an existing person's account.
- Realtime off (nothing uses it; the CSP has no `wss:`).

## Release a stuck sign-in account (`account_conflict`)

```bash
node scripts/admin/release.ts <id|id-prefix|email>          # dry run
node scripts/admin/release.ts <id|id-prefix|email> --yes
```

It deletes the schedule of the bound id and moves the id to `previous_user_id`. The next sign-in with the invited address binds the new account and moves the rest of the data. Without `--yes` it only prints the database host, the person (short id, address, bound id) and their row counts, so you see which database you are about to change.

## Export and delete a person's data

Both are the person's own buttons in Settings ("Export my data", "Delete my account", typed confirmation `delete`), backed by `export_my_data()` and `delete_my_account()` (migration `009`).

- **Export** returns one JSON document: the account row, every row of every table with a `user_id` column, and the exercises of their blocks. The browser saves it as `<brand>-data-<date>.json`.
- **Delete** runs in one transaction, in this order: `session_sets`, `sessions`, `session_notes`, `block_exercises` and `blocks`, `schedule_history`, `schedules`, `preferences`, any other table with a `user_id`, `allowed_users`. Then it deletes the `auth.users` row inside an exception block. The table list comes from the catalog, and a test fails when a table is left out. The answer is `auth_deleted: true`, or `auth_deleted: false` plus `auth_error` (SQL state and message) when the database may not delete the sign-in account. The data is already gone in that case.
- The invite a person redeemed is deleted with them (and is in their export). Failed redemptions recorded for their address are removed.

### When `auth_deleted` is false

The person sees a screen telling them to contact support (or whoever invited them).

1. Dry run: `node scripts/admin/purge.ts --email <address>` prints the database host, the person and their row counts, then stops.
2. Run it: add `--yes`. `purge` is a retry, nothing more. It repeats the in-function delete and, if that is refused again, tries `DELETE FROM auth.users` on its own connection and prints the real error.
3. If both are refused, delete the user in the Supabase dashboard (Authentication, Users). This is the real fallback. Re-running is safe.

### First delete on the real project

This is a human step. The code assumes a `SECURITY DEFINER` function owned by `postgres` on Supabase may `delete from auth.users`. The tests use a stub of Supabase's `auth` schema, so this was never tested against the real one.

1. Create a throwaway account: invite, sign in, onboard, log a workout.
2. Delete it from Settings.
3. Check that the person is signed out, `allowed_users` and every table have no row for the id, and Authentication, Users no longer lists it.
4. If `auth_deleted` is `false`, the app tells the person; run `purge`. Nothing else is lost.

### Backups

The notice says only that Supabase keeps its own backups and that copies of deleted data may remain for a limited time set by Supabase's plan (one sentence, `DELETION_RETENTION` in `constants/copy.ts`). It promises no number of days until the owner has run the restore drill ([restore.md](restore.md)). The pending edit is in [../privacy-review.md](../privacy-review.md).

## Monthly run cost guard

`npm run coach:run -- --all-expired` exits 1 before building anything when more than `COACH_MAX_USERS_PER_RUN` people are due (default 25), so the workflow fails visibly. A spike usually means schedules were deleted by mistake. If many blocks are really due, raise the limit for that run and run again:

```bash
COACH_MAX_USERS_PER_RUN=40 npm run coach:run -- --all-expired
```

For the workflow, set the GitHub repository variable of that name. The run prints each person's input and output tokens, an estimated dollar cost (prices in `coach/model/prices.ts`; the Anthropic console has the bill) and a total.

**Set a spend limit with your model provider**: set a monthly limit on the account or workspace that owns `COACH_API_KEY`, and a notification threshold below it (Anthropic: Console, Settings, Limits). A runaway loop then stops at the limit instead of at your card. Use a key of its own for this app so rotating it affects nothing else.

## Where the secrets live

| Secret | Where |
|---|---|
| `COACH_API_KEY`, `DATABASE_URL`, optional `DATABASE_CA` | GitHub Actions secrets (monthly run) |
| `BACKUP_AGE_PUBLIC_KEY` (weekly backup), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (smoke check) | GitHub repository secrets |
| `BACKUP_DATABASE_URL` | GitHub environment `backup` (branch `main` only, no reviewers) |
| `DATABASE_URL_DIRECT`, `DATABASE_CA` | GitHub protected environment `production`, for `migrate.yml` |
| `DATABASE_URL_DIRECT`, the three `VITE_*` values, `VITE_SUPPORT_EMAIL` | Netlify environment variables |

The anon key is public by design. Never commit `.env`. Rotation: [secret-rotation.md](secret-rotation.md).

## Deploy notes for this group

Netlify runs `npm run migrate` **before** the new frontend ships, so for a short moment the old app runs against the new database. That is safe: the migrations only add (`007` adds columns and replaces `enrollment()` with a superset answer; `008` and `009` add tables and functions; `010` adds NOT VALID checks and tightens the trigger for `anon` and `authenticated`).

After the deploy, **every existing friend sees the terms card once** ("We added a privacy notice and a health disclaimer. Please read and continue."), after any workout in progress ends. Saving it records `terms_version`, `terms_at` and `terms_first_at` on their row. The security headers ship in the same deploy: run the checklist in [csp.md](csp.md), including an installed PWA on iOS and Android.

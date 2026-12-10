# Security runbook

What the owner does, in one place. The headers are in [csp.md](csp.md); sign-in and the row-level-security design are [../auth.md](../auth.md) and [../rls.md](../rls.md). The repo `.env` is production: use the database you mean, and never run these against a database you only meant to test with.

## Inviting a friend (invite codes)

```bash
node scripts/admin/invite.ts create --name "Mia Costa" --days 7   # prints the code ONCE; it is stored only as a hash
node scripts/admin/invite.ts list                                  # open, used, revoked or expired; never a code
node scripts/admin/invite.ts revoke <id>
node scripts/admin/invite.ts reset-attempts --email <address>      # clears a lockout (prints how many rows)
```

Send the code privately, and tell the friend to **copy and paste it, not retype it** (a mistyped code counts against the limit below). The friend opens the app, signs in (Google, or the email code: the address must be one they can read), sees "This email address isn't on the list", taps **Have an invite code?** and types it. `redeem_invite` (migration `008`) then, in one transaction, consumes the code and creates their `allowed_users` row from the address they signed in with, and the name you gave; the row gets a random id (there is no slug since migration `015`). The next screen is onboarding; run `npm run coach:run -- --user <person>` once they finish it (or wait for the daily run).

- A code is 128 random bits, expires (default 7 days, at most 30), works once and is never stored in the clear. **Failed attempts are limited per person and per mailbox:** five in an hour by one sign-in account, **or** by one normalised address (lower case, the `+tag` removed, dots removed for `gmail.com` and `googlemail.com`), lock that person out for the hour, even for a correct code; throwaway accounts on one mailbox share the budget. A friend who is locked out: `node scripts/admin/invite.ts reset-attempts --email <their address>` clears the counters for that address (and for any sign-in account that uses it). The counter is `invite_attempts`, cleared after a day.
- **The all-people count never refuses anyone.** A global limit would let a stranger lock every invitee out with throwaway accounts, so it is only an alert: at 500 failed redemptions in an hour the database logs a WARNING (`invite_attempts: N failed redemptions in the last hour`; look for it in Supabase, Logs, Postgres). Creating the accounts is what the dashboard bounds (next bullet).
- **Rotating / withdrawing:** `revoke` an unused invite. A code that leaked after it was used is harmless. If the open ones are in doubt, revoke them all and create new ones.
- `shouldCreateUser` stays true on purpose: a friend must be able to create a sign-in account **before** they can redeem. The list, not the sign-in page, keeps strangers out, and **account creation is bounded in the Supabase dashboard, not in the database**. If invites are the only way in, you may also disable new sign-ups there (Authentication, Sign In / Providers, "Allow new users to sign up") while nobody is waiting to redeem, and turn it on for the day you invite someone. Bound the rest:
  - Authentication, Providers, Email: set a **custom SMTP** server (the built-in one is capped and shared); keep **Confirm email** on; set **Email OTP expiry** short (for example 10 minutes) and the OTP length to what `VITE_OTP_LENGTH` says.
  - Authentication, Rate Limits: lower "emails sent" and "sign-ins and sign-ups" per hour to the size of your circle.
  - Authentication, Attack Protection: turn on **CAPTCHA** (hCaptcha or Turnstile) if strangers ever find the page.
  - Authentication, URL Configuration: the site URL and redirect list contain only your own origin(s); Authentication, Providers, Google: **Production** publishing status and only your own authorized origins.
  - Authentication, Sign In / Providers: **Link accounts** (automatic identity linking) only if you understand that an unconfirmed address can be attached to an existing person's account.
  - Realtime off (nothing uses it; the CSP has no `wss:`).

## Releasing a sign-in account that is stuck (`account_conflict`)

`node scripts/admin/release.ts <id|id-prefix|email>` replaces the old SQL transaction: it deletes the schedule of the bound id and moves the id to `previous_user_id`. The next sign-in with the invited address binds the new account and moves the rest of the data. Like `purge`, it is a **dry run unless you pass `--yes`**: it prints the database host, the person (short id, address, bound id) and their row counts first, so you can see which database you are about to change.

## Export and delete a person's data

Both are the person's own buttons in Settings ("Export my data", "Delete my account", typed confirmation `delete`), backed by `export_my_data()` and `delete_my_account()` (migration `009`).

- **Export** returns one JSON document: the account row and every row of every table with a `user_id` column, plus the exercises of their blocks. The browser saves it as `cebola-fit-data-<date>.json`.
- **Delete** runs in one transaction in this order: `session_sets`, `sessions`, `session_notes`, `block_exercises` and `blocks`, `schedule_history`, `schedules`, `preferences`, any other table that has a `user_id`, `allowed_users`; then it deletes the `auth.users` row inside an exception block. The table list is read from the catalog and a test fails when a table is left out. It answers `auth_deleted: true`, or `auth_deleted: false` when the database is not allowed to delete the sign-in account: the data is already gone, and the answer carries `auth_error` (the SQL state and message the database gave). **`purge` is a retry, nothing more**: `node scripts/admin/purge.ts --email <address>` prints the database host, who the person is and their row counts and stops (a dry run); add `--yes` to run it. It repeats the same in-function delete and, if that is refused again, tries `DELETE FROM auth.users` directly on its own connection and prints the real error. **The Supabase dashboard (Authentication, Users, delete the user) is the real fallback**: when both are refused, do it there; the data is already gone. Running it again is safe. The person sees the screen that tells them to contact support (or the person who invited them) when the sign-in account stayed; the owner finishes it from the dashboard.
- **The first delete on the real project is a human step.** What the code assumes: a `SECURITY DEFINER` function owned by `postgres` on Supabase may `delete from auth.users` (the common pattern for "delete my account" RPCs). It could not be tested here, because the tests use a stub of Supabase's `auth` schema. Create a throwaway account (invite, sign in, onboard, log a workout), delete it from Settings, and check: the person is signed out, `allowed_users` and every table have no row for the id, and Authentication, Users no longer lists it. If `auth_deleted` comes back `false`, the app tells the person and you run `purge`; nothing else is lost.
- **Backups.** The notice says only that Supabase keeps its own backups and that copies of deleted data may remain there for a limited time set by Supabase's plan (one sentence, `DELETION_RETENTION` in `constants/copy.ts`). It promises no number of days until the owner has exercised the restore drill of the weekly backup job ([restore.md](restore.md)); the pending edit is in [../privacy-review.md](../privacy-review.md).
- The invite a person redeemed is deleted with them (and is part of their export), and failed redemptions recorded for their address are removed.

## The monthly run's cost guard

`npm run coach:run -- --all-expired` stops before building anything when more than `COACH_MAX_USERS_PER_RUN` people are due (default 25) and exits 1, so the workflow fails visibly. A spike usually means schedules were deleted by mistake, not that everyone needs a block. If many blocks really are due, set the limit for that run (`COACH_MAX_USERS_PER_RUN=40 npm run coach:run -- --all-expired`, or the GitHub repository variable of that name for the workflow) and run it again. The run prints each person's input and output tokens and an estimated dollar cost (prices in `coach/model/prices.ts`; an estimate, the Anthropic console has the bill) and a total at the end.

**Set the Anthropic spend limit** in the Anthropic Console: Settings, Limits, set a monthly spend limit for the workspace that owns `ANTHROPIC_API_KEY` (and a notification threshold below it). A runaway loop then stops at the limit instead of at your card. Use a key of its own for this app so rotating it affects nothing else.

## Where the secrets live

`ANTHROPIC_API_KEY`, `DATABASE_URL` and the optional `DATABASE_CA` are GitHub Actions secrets (the monthly run); `BACKUP_AGE_PUBLIC_KEY` (the weekly backup), `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the smoke check) are repository secrets too; `BACKUP_DATABASE_URL` lives in the GitHub environment `backup` (branch `main` only, no reviewers); `DATABASE_URL_DIRECT` and `DATABASE_CA` also live in the protected `production` environment for `migrate.yml`; `DATABASE_URL_DIRECT` and the three `VITE_*` values (and `VITE_SUPPORT_EMAIL`) are Netlify environment variables. The anon key is public by design. Never commit `.env`. Rotation: [secret-rotation.md](secret-rotation.md).

## Deploying this group

Netlify runs `npm run migrate` **before** the new frontend ships, so for a short moment the old app runs against the new database. That is safe: the migrations only add (`007` adds columns and replaces `enrollment()` with a superset answer; `008`, `009` add tables and functions; `010` adds NOT VALID checks and tightens the trigger for `anon` and `authenticated`). After the deploy, **every existing friend sees the terms card once** ("We added a privacy notice and a health disclaimer. Please read and continue."), after any workout in progress ends; saving it records `terms_version`, `terms_at` and `terms_first_at` on their row. The security headers are the second part of the same deploy: run the checklist in [csp.md](csp.md), including an installed PWA on iOS and on Android.

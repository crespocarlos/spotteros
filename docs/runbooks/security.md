# Security runbook

Owner tasks for invites, deletion and spend. Headers: [csp.md](csp.md). Design: [../auth.md](../auth.md), [../rls.md](../rls.md). The scripts read `.env.local` by default and production (`.env.production`) only with `--prod`: add it when you mean production, and read the host each prints.

## Invites

```bash
node scripts/admin/invite.ts create --name "Mia Costa" --days 7   # prints the code ONCE; stored only as a hash
node scripts/admin/invite.ts list                                  # open, used, revoked or expired; never a code
node scripts/admin/invite.ts revoke <id>
node scripts/admin/invite.ts reset-attempts --email <address>      # clears a lockout (prints how many rows)
```

The walk-through is [people.md](people.md). `redeem_invite` consumes the code and creates the `allowed_users` row in one transaction.

- A code is 128 random bits, expires (default 7 days, at most 30), works once and is never stored in the clear.
- **Failed attempts are limited per person and per mailbox.** Five in an hour from one sign-in account, or from one normalised address (lower case, `+tag` removed, dots removed for `gmail.com` and `googlemail.com`), lock that person out for the hour, even for a correct code. `reset-attempts` unlocks. The counter is `invite_attempts`, cleared after a day.
- **The all-people count never refuses anyone.** A global limit would let a stranger lock every invitee out with throwaway accounts. At 500 failed redemptions in an hour the database logs a WARNING (`invite_attempts: N failed redemptions in the last hour`; Supabase, Logs, Postgres).
- `revoke` withdraws an invite. A code that leaked after use is harmless. If the open ones are in doubt, revoke them all and create new ones.

### Bound account creation

**The invite is checked before the account exists**, by the Before User Created hook (`hook_before_user_created`, migration 019). Turn it on: Authentication, Hooks, Before User Created, Postgres function `public.hook_before_user_created` ([launch.md](launch.md), item 7). With it on, a new sign-in account is created only for an address on the list or one reserved on the sign-in screen with a valid code (`reserve_invite`: one hour, at most five addresses per code in total). `reserve_invite` has no attempt limit and logs nothing to `invite_attempts`: a 128-bit code cannot be guessed, and a failed reservation never counts against the redemption limit above, so a stranger typing someone's address cannot lock them out. Without it, sign-up is open to anyone holding the anon key. `shouldCreateUser` stays true on purpose: the hook is the gate, and a friend still redeems the code after signing in. Do not turn off "Allow new users to sign up": invitees could not sign up at all. Also:

- Authentication, Providers, Email: custom **SMTP**, **Confirm email** on, a short **Email OTP expiry** (for example 10 minutes), OTP length equal to `VITE_OTP_LENGTH`.
- Authentication, Rate Limits: lower "emails sent" and "sign-ins and sign-ups" per hour to the size of your circle.
- Authentication, Attack Protection: **CAPTCHA** if strangers find the page.
- Authentication, URL Configuration: only your own origin(s). Providers, Google (with Google sign-in): **Production** publishing status and only your own authorized origins.
- Enable **Link accounts** only if you accept that an unconfirmed address can be attached to an existing person's account.
- Realtime off (nothing uses it; the CSP has no `wss:`).

## Export and delete

Both are the person's buttons in Settings ("Export my data", "Delete my account", typed confirmation `delete`), backed by `export_my_data()` and `delete_my_account()` (`db/migrations/000_schema_v1.sql`).

- **Export** returns one JSON document: the account row, every row of every table with a `user_id` column, and the exercises of their blocks.
- **Delete** runs in one transaction: every table with a `user_id` (the list comes from the catalog, and a test fails when one is left out), `allowed_users`, the invite they redeemed and the failed redemptions recorded for their address. Then it deletes the `auth.users` row inside an exception block. The answer is `auth_deleted: true`, or `auth_deleted: false` plus `auth_error` when the database may not delete the sign-in account. The data is already gone in that case.

When `auth_deleted` is false the person sees a screen telling them to contact support. Finish with `purge.ts` or the Supabase dashboard: [people.md](people.md).

### First delete on the real project

The code assumes a `SECURITY DEFINER` function owned by `postgres` on Supabase may `delete from auth.users`. The tests use a stub of Supabase's `auth` schema, so this was never tested against the real one.

1. Create a throwaway account: invite, sign in, onboard, log a workout.
2. Delete it from Settings.
3. Check that the person is signed out, `allowed_users` and every table have no row for the id, and Authentication, Users no longer lists it.
4. If `auth_deleted` is `false`, run `purge` ([people.md](people.md)).

### Backups

The notice and the delete sheet say one sentence about backups (`deletionRetention` in `frontend/src/operatorFacts.ts`). It always says Supabase keeps its own backups, for a time set by Supabase's plan. With `operator.backups.enabled` true (the default) it also says the owner keeps an encrypted weekly backup for `operator.backups.retentionDays` days; set it to `false` in `instance/spotter.config.json` when you do not run `backup.yml`. The restore drill is still pending ([restore.md](restore.md), [../privacy-review.md](../privacy-review.md)).

## Block run cost guard

`npm run coach:run -- --all-expired` exits 1 before building anything when more than `COACH_MAX_USERS_PER_RUN` people are due, so the workflow fails visibly. A spike usually means schedules were deleted by mistake. If many blocks are really due, raise the limit for that run:

```bash
COACH_MAX_USERS_PER_RUN=40 npm run coach:run -- --all-expired
```

For the workflow, set the repository variable of that name. The run prints each person's tokens, an estimated cost (prices in `coach/model/prices.ts`) and a total.

**Set a spend limit with your model provider**: a monthly limit on the account or workspace that owns `COACH_API_KEY`, and a notification threshold below it. A runaway loop then stops at the limit instead of at your card. Use a key of its own for this app.

## Where the secrets live

| Secret | Where |
|---|---|
| `COACH_API_KEY`, `DATABASE_URL`, `DATABASE_CA`, `BACKUP_AGE_PUBLIC_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | GitHub repository secrets |
| `BACKUP_DATABASE_URL` | GitHub environment `backup` (branch `main` only, no reviewers) |
| `DATABASE_URL_DIRECT`, `DATABASE_CA` | GitHub environment `production`, for `migrate.yml` |
| `DATABASE_URL_DIRECT`, the three `VITE_*` values, `VITE_SUPPORT_EMAIL` | Netlify environment variables |

The anon key is public by design. Never commit `.env.local` or `.env.production`. Rotation: [secret-rotation.md](secret-rotation.md).

`DATABASE_CA` is optional and not secret. Every database connection (the command-line tools, the Netlify migrate step, the Actions, the backup's `pg_dump`) verifies the server certificate: against `DATABASE_CA` when set, else the Supabase root bundled in `lib/db/supabase-root-2021-ca.pem` (its expiry is in the yearly review of [releases.md](releases.md)), else, for a host that is not Supabase, the system CAs. `DATABASE_TLS=no-verify` turns the check off with a warning; use it only for a non-Supabase host with no public CA, never for Supabase. A connection URL's own TLS parameters are handled before connecting: `sslmode=require`, `verify-ca`, `verify-full` or `ssl=true` is removed, so the check above applies; a parameter that would weaken or replace it (`sslmode=disable`, `allow`, `prefer`, `no-verify`, `ssl=false`, `sslrootcert`, `sslcert`, `sslkey`, `sslpassword`, `uselibpqcompat`) is refused with an error naming it.

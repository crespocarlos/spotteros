# Admin

The in-app admin page (`#/admin`, a row in Settings) is for the person who runs the deployment: list people, invite, see app errors, remove someone. Raw data, SQL, backups and logs stay in Supabase Studio and the CLIs under `scripts/admin/`.

## Who is an admin

Nobody until granted. `allowed_users.is_admin` can be set only from the command line:

```bash
node scripts/admin/admin.ts list
node scripts/admin/admin.ts grant <id|id-prefix|email>          # dry run: prints the database and the person
node scripts/admin/admin.ts grant <id|id-prefix|email> --yes
node scripts/admin/admin.ts revoke <id|id-prefix|email> --yes
```

`authenticated` holds no grant on `allowed_users` and no database function changes the flag, so nobody can self-promote. Only a signed-in, not removed person can be granted it. A removed admin loses access at once. Grant a second admin only to someone you would give the Supabase project to.

## What the page does

| Section | Action | Notes |
|---|---|---|
| People | List people, remove one. | No email shown. Removing sets `removed_at` (data stays) and asks twice. An admin cannot be removed here: revoke first. |
| Invites | Create (name, 1 to 30 days), list the last 100, revoke an open one. | The code is shown once; only its sha256 is stored. Limit: 20 invites an hour per admin. |
| App errors | Messages reported in the last 7 days, grouped. | Read only; same data as `node scripts/admin/errors.ts summary`. |
| Admin activity | The last 20 admin actions. | Stored in `admin_actions`; deleting an admin's account keeps the rows. |

Not in the page, on purpose: purge (`purge.ts`), release (`release.ts`), the exercise bank, running the coach, raw rows. Those need the owner connection and a dry run read by a human.

## Protection

- Every `admin_*` function is `SECURITY DEFINER` with `search_path = ''` and starts with `require_admin()`. A non-admin gets `forbidden`; `anon` cannot execute them.
- The Settings row and the page check `is_admin()`, but the database is the boundary. `db/tests/admin.test.ts` and the access inventory fail on a wrongly open function; the daily smoke check refuses `anon` on each.
- An admin sees a name, a short id, a state and the last workout date. Never workouts, profile, notes or email.
- A lost answer to "Create invite" can leave an invite whose code nobody saw. Check the list and revoke the stray one.

## Elsewhere

- Studio: protect the account with a hardware key or authenticator app.
- Restore: [runbooks/restore.md](runbooks/restore.md). Enrollment, release, purge: [runbooks/enrollment.md](runbooks/enrollment.md). Errors: [runbooks/errors.md](runbooks/errors.md). Security settings: [runbooks/security.md](runbooks/security.md).

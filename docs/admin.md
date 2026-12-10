# Admin

The admin is a small page inside the app (`#/admin`, a row in Settings) for the person who runs the deployment. It does the few things you do often: see who is on the list, invite someone, see what broke, remove someone. Everything else stays in **Supabase Studio** and in the CLIs under `scripts/admin/`: raw tables, SQL, backups, logs and the Auth users list are what Studio already does well, and this project does not rebuild it.

## Who is an admin

Nobody, until you say so. The flag `allowed_users.is_admin` can be set only from the command line with the database connection you already hold:

```bash
node scripts/admin/admin.ts list
node scripts/admin/admin.ts grant <id|id-prefix|email>          # a dry run: prints the database and the person
node scripts/admin/admin.ts grant <id|id-prefix|email> --yes
node scripts/admin/admin.ts revoke <id|id-prefix|email> --yes
```

A person cannot make themselves an admin: `authenticated` holds no grant on `allowed_users`, and no database function changes the flag. Only someone who has signed in and is not removed can be granted it. A removed admin loses access at once.

## What the page does

| Section | What you can do | Notes |
|---|---|---|
| People | See every person on the list (name, short id, active, invited or removed, last workout). Remove one. | No email is shown. Removing sets `removed_at`, like `enroll_user.py remove`: they are locked out now and their data stays. It asks twice (a dry run names who, then you confirm). An admin cannot be removed here: revoke the flag first. |
| Invites | Create an invite (a name and 1 to 30 days), see the status of the last 100, revoke an open one. | The code is made in the database and shown **once**; only its sha256 is stored. At most 20 invites an hour per admin. |
| App errors | The messages people's apps reported in the last 7 days, grouped, with how many people hit each. | Read only. The same data as `node scripts/admin/errors.ts summary`. |
| Admin activity | The last 20 things an admin did: created or revoked an invite, removed a person. | Stored in `admin_actions` (admin id, action, target). Deleting an admin's account does not delete these rows. |

Not in the page, on purpose: deleting a person's data (`scripts/admin/purge.ts`), releasing an account (`release.ts`), editing the exercise bank, running the coach (the GitHub Action), and reading raw rows. Those need the owner connection and a human reading a dry run.

## How it is protected

- Every `admin_*` database function is `SECURITY DEFINER` with `search_path = ''` and starts with `require_admin()`: anyone who is not an enrolled, not removed admin gets `forbidden` before anything is read. `anon` cannot execute them at all.
- The app shows the Settings row only when `is_admin()` says so, and the page asks again; neither is a security boundary, the database is. `npm run test:db` (`db/tests/admin.test.ts`, the access inventory) fails if a function is open to the wrong role, and the daily smoke check refuses `anon` on each one.
- Nothing here reaches a person's workouts, profile, notes or email. An admin sees a name, a short id, a state and the date of the last workout.
- The page is a lazy chunk and adds about 250 bytes to the app's entry bundle. Opening Settings asks the database `is_admin()` once per person per page load (one small call, no chunk download); only an admin who opens the page downloads the admin chunk.
- A lost answer to "Create invite" can leave an invite whose code nobody saw: check the list before trying again and revoke the stray one.

## For a small deployment

If you are the only admin, grant yourself and nobody else. A second admin is a second account that can invite and remove people; grant it to someone you would give the Supabase project to. Rotating who is an admin is `revoke` then `grant`.

## Where the rest lives

- Raw data, SQL, Auth users, logs: the Supabase dashboard (Studio). Keep that account protected with a hardware key or an authenticator app.
- Backups and restore: [runbooks/restore.md](runbooks/restore.md).
- Enrollment by hand, release and purge: [runbooks/enrollment.md](runbooks/enrollment.md).
- Errors in depth: [runbooks/errors.md](runbooks/errors.md).
- The security settings that sit outside the code: [runbooks/security.md](runbooks/security.md).

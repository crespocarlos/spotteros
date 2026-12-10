# Launch checklist

One page, in order. Items 1 to 8 block inviting friends; 9 to 12 can follow. Each line points to the runbook with the detail. A workflow file can be run from the Actions tab only once it is on `main`, which is why the order matters ([migrations.md](migrations.md)).

## Before you merge anything

- [ ] **1. Safety net.** Take a manual dump from your laptop, or confirm Supabase's own backup exists (Database, Backups). Turn on **Netlify failed-deploy email notifications** (Site configuration, Notifications): without them a failed migrate step is silent and the site keeps the old deploy.
  ```bash
  pg_dump --format=custom --no-owner --no-privileges --schema=public --schema=auth "$DATABASE_URL_DIRECT" -f ~/before-deploy.dump
  ```
- [ ] **2. Netlify variables** (Site configuration, Environment variables). Launch-blocking and easy to forget:
  - `VITE_SUPPORT_EMAIL`: unset removes every "Email support" link and the crash screen's contact line. The production build prints a `!!! WARNING` in the Netlify log when it is missing, and still builds.
  - `VITE_OTP_LENGTH`: must equal Supabase's Authentication, Email OTP length. A wrong value breaks email sign-in for everyone.
  - `DATABASE_URL_DIRECT` (the session pooler URL; the build's migrate step needs it), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GOOGLE_CLIENT_ID`, optional `DATABASE_CA`.
- [ ] **3. GitHub** ([github-settings.md](github-settings.md)):
  - Repository secrets `COACH_API_KEY`, `DATABASE_URL`, `BACKUP_AGE_PUBLIC_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional `DATABASE_CA`.
  - Environment `production` (you as reviewer, branch `main` only) with `DATABASE_URL_DIRECT`.
  - Environment `backup` (branch `main` only, no reviewers) with `BACKUP_DATABASE_URL` (no `sslmode=`).
  - Make the `age` key pair and store the private key offline in two places ([restore.md](restore.md)).
- [ ] **4. Verify the pinned action** in `backup.yml`. It must print `ea165f8d65b6e75b540449e92b4886f43607fa02`.
  ```bash
  gh api repos/actions/upload-artifact/git/ref/tags/v4.6.2 --jq .object.sha
  ```
- [ ] **5. Spend and Supabase settings** ([security.md](security.md)): a monthly spend limit and a notification threshold with your model provider. In the Supabase dashboard: custom SMTP, Confirm email on, a short OTP expiry, rate limits, CAPTCHA if public, URL configuration, Google set to Production.

## Deploy

- [ ] **6. Deploy `main`.** The Netlify log must say `apply 006...` (and so on) with no error ([migrations.md](migrations.md)).
- [ ] **7. Rehearse a migration you cannot undo** on a Supabase branch before it deploys. The privacy-notice card appears once for an existing account (people who accepted an older version are told it was updated).

## After the first deploy

- [ ] **8. First runs.**
  1. Set the repository variable `ENABLE_SCHEDULED` to `true` (Settings, Secrets and variables, Actions, Variables). Without it the daily, weekly and Monday schedules never run.
  2. Actions, **Backup Database**: an artifact `cebola-backup-...` appears and the log says the dump has `public.sessions` and `public.allowed_users`.
  3. Actions, **Smoke Check**.
  4. Actions, **Generate Monthly Workout** with `dry_run` ticked and a `user` (an id or its first 8 hex characters).
  5. Open the app on iOS and Android and run the [csp.md](csp.md) post-deploy checklist.
  6. Throw an error on a test account and see it in `node scripts/admin/errors.ts list`.
  7. Run the first real delete on a throwaway account.
  8. Turn on branch protection and secret scanning with push protection ([github-settings.md](github-settings.md)).

## Soon after

- [ ] **9. Restore drill** into a throwaway Supabase branch ([restore.md](restore.md)). Then re-read the privacy retention sentence ([../privacy-review.md](../privacy-review.md), "Pending item").
- [ ] **10. Dependabot** after your launch changes are merged: one pull request at a time, CI green, TypeScript last and alone. The three majors are ignored in `dependabot.yml` ([github-settings.md](github-settings.md)).
- [ ] **11. Tag `v1.0.0`**: set the date in [CHANGELOG.md](../../CHANGELOG.md), tag, release, smoke ([releases.md](releases.md)).
- [ ] **12. Yearly**: the dated review list in [releases.md](releases.md) (Node LTS April 2027, `PG_MAJOR`, the CA expiry, the `age` key, Dependabot majors).

Already done by the code (no checkbox): the time zone is sent for the first block and remembered per person; the crash screen has "Sign out and start fresh".

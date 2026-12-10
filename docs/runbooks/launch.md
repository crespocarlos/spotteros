# Launch checklist

In order. Items 1 to 8 block inviting friends; 9 to 12 can follow. A workflow can be run from the Actions tab only once its file is on `main`, which is why the order matters.

## Before you merge anything

- [ ] **1. Safety net.** Take a manual dump, or confirm Supabase's own backup exists (Database, Backups). Turn on **Netlify failed-deploy email notifications** (Site configuration, Notifications): without them a failed migrate step is silent and the site keeps the old deploy.
  ```bash
  pg_dump --format=custom --no-owner --no-privileges --schema=public --schema=auth "$DATABASE_URL_DIRECT" -f ~/before-deploy.dump
  ```
- [ ] **2. Netlify variables** (Site configuration, Environment variables):
  - `VITE_SUPPORT_EMAIL`: unset removes every "Email support" link and the crash screen's contact line. The build logs a `!!! WARNING` and still builds.
  - `VITE_OTP_LENGTH`: must equal Supabase's Email OTP length, or email sign-in breaks for everyone.
  - `DATABASE_URL_DIRECT` (session pooler URL, used by the build's migrate step), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_GOOGLE_CLIENT_ID`, optional `DATABASE_CA`.
- [ ] **3. Supabase** ([supabase-cutover.md](supabase-cutover.md)).
- [ ] **4. GitHub** ([github-settings.md](github-settings.md)): secrets, the `production` and `backup` environments, the pinned action check. Make the `age` key pair and store the private key offline in two places ([restore.md](restore.md)).
- [ ] **5. Spend and sign-up limits** ([security.md](security.md)): a monthly spend limit and a notification threshold with your model provider; the Supabase sign-up settings.

## Deploy

- [ ] **6. Deploy `main`.** The Netlify log must say `apply 006...` (and so on) with no error ([migrations.md](migrations.md)).
- [ ] **7. Before a migration you cannot undo**, rehearse it on a Supabase branch ([migrations.md](migrations.md)). Existing accounts see the privacy-notice card once.

## After the first deploy

- [ ] **8. First runs.**
  1. Set the repository variable `ENABLE_SCHEDULED` to `true`. Without it no schedule runs.
  2. Actions, **Backup Database**: an artifact `cebola-backup-...` appears and the log says the dump has `public.sessions` and `public.allowed_users`.
  3. Actions, **Smoke Check**.
  4. Actions, **Generate Monthly Workout** with `dry_run` ticked and a `user`.
  5. Open the app on iOS and Android and run the [csp.md](csp.md) checklist.
  6. Throw an error on a test account and see it in `node scripts/admin/errors.ts list`.
  7. Run the first real delete on a throwaway account ([security.md](security.md)).
  8. Turn on branch protection and push protection ([github-settings.md](github-settings.md)).

## Soon after

- [ ] **9. Restore drill** into a throwaway Supabase branch ([restore.md](restore.md)). Then re-read the privacy retention sentence ([../privacy-review.md](../privacy-review.md), "Pending item").
- [ ] **10. Dependabot** ([github-settings.md](github-settings.md)).
- [ ] **11. Tag `v1.0.0`**: set the date in [CHANGELOG.md](../../CHANGELOG.md), tag, release, smoke ([releases.md](releases.md)).
- [ ] **12. Yearly**: the review list in [releases.md](releases.md).

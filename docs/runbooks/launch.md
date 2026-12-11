# Launch checklist

For a new deployment: a fresh Supabase project, no accounts yet. In order. Items 1 to 9 block inviting anyone else; 10 to 12 can follow. Setup steps in full: [../self-hosting.md](../self-hosting.md).

## Before the first deploy

- [ ] **1. Supabase** ([supabase-cutover.md](supabase-cutover.md)): the project, the Email provider (and Google, only for Google sign-in), the Email OTP length, a custom SMTP sender. The database starts empty; the first build creates every table.
- [ ] **2. Netlify** (Site configuration, Environment variables):
  - `VITE_SUPPORT_EMAIL`: unset removes every "Email support" link and the crash screen's contact line. The build logs a `!!! WARNING` and still builds.
  - `VITE_OTP_LENGTH`: must equal Supabase's Email OTP length, or email sign-in breaks for everyone.
  - `DATABASE_URL_DIRECT` (session pooler URL, used by the build's migrate step), `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional `DATABASE_CA`. Optional `VITE_GOOGLE_CLIENT_ID`: unset, there is no Google sign-in and the sign-in screen offers the email code alone ([../auth.md](../auth.md#google-sign-in-is-optional)).
  - Turn on **failed-deploy email notifications** (Site configuration, Notifications): without them a failed migrate step is silent and the site keeps the old deploy.
  - Custom Supabase domain only: replace the Supabase origin in `netlify.toml` ([csp.md](csp.md)). A hosted project needs no edit.
- [ ] **3. GitHub** ([github-settings.md](github-settings.md)): a private repository with Issues on (the alerts are issues), secrets, the `production` and `backup` environments, the pinned action check. Make the `age` key pair and store the private key offline in two places ([restore.md](restore.md)). Leave `ENABLE_SCHEDULED` unset for now.
- [ ] **4. Spend and sign-up limits** ([security.md](security.md)): a spend limit and a notification threshold with your model provider, on a key used only by this app; the Supabase sign-up settings.
- [ ] **5. Privacy notice.** `frontend/src/content/privacy.ts` is a draft template: review it against how you run the app ([../privacy-review.md](../privacy-review.md)).

## Deploy

- [ ] **6. Deploy `main`, once `npm run doctor -- --strict` passes.** Run it with `--prod` (it reads `.env.production`) and the GitHub CLI signed in: it runs the build's checks on the instance config and checks the GitHub secrets and environments each workflow needs, a private repository and Issues switched on (names only, never values). Each of those is a warning, and so is GitHub left unchecked; `--strict` turns every warning into a failure. It lists the Netlify variables of item 2 for you to check by hand. On a fresh database the Netlify log must say `apply 000_schema_v1.sql` and on through the newest migration, with no error ([migrations.md](migrations.md)).
- [ ] **7. LAUNCH-BLOCKING: switch on the sign-up hook.** In Supabase, Authentication, Hooks, add **Before User Created** with the Postgres function `public.hook_before_user_created` (created by migration 019, so after step 6). Until it is on, sign-up is open: anyone with the public anon key can create sign-in accounts, spend your email quota and lock invitees out. With it on, a new account is created only for an address on the list or one reserved with an invite code on the sign-in screen ([../auth.md](../auth.md)). `npm run doctor` cannot see this setting: check it in the dashboard. Test it: an email code for an address that is not invited, with no code typed, is refused with "This app is invite-only".
- [ ] **8. Invite yourself.** The command-line tools read `.env.local` by default; production values go in `.env.production`, which a command reads only with `--prod` ([../self-hosting.md](../self-hosting.md)). `node scripts/admin/invite.ts create --name "Your Name" --prod`. On the sign-in screen press "I have an invite code", enter it, then sign in with an email code (this proves `VITE_OTP_LENGTH`) and, if you offer it, with Google; enter the code again if asked (it is filled in), finish onboarding. Make yourself admin: `node scripts/admin/admin.ts grant <your email> --prod --yes` ([../admin.md](../admin.md)). `node scripts/admin/admin.ts list --prod` then prints your id.

## After the first deploy

- [ ] **9. First runs.** Manual runs need no variable.
  1. Actions, **Backup Database**: an artifact `db-backup-...` appears and the log says the dump has `public.sessions` and `public.allowed_users`.
  2. Actions, **Smoke Check**.
  3. Actions, **Generate Training Blocks** with `dry_run` ticked and, as `user`, the first 8 characters of your id (never a name or an email: run inputs are visible in the repository). It worked when the job summary says "dry run, nothing saved: 1 would be saved". Then once without `dry_run` for your first block.
  4. Open the app on iOS and Android and run the [csp.md](csp.md) checklist.
  5. Throw an error on a test account and see it in `node scripts/admin/errors.ts list`.
  6. Run the first real delete on a throwaway account ([security.md](security.md)).
  7. Turn on branch protection and push protection ([github-settings.md](github-settings.md)).
  8. Last, once the dry run worked: set the repository variable `ENABLE_SCHEDULED` to `true`. Without it no schedule runs (the daily block run, the smoke check, the weekly backup and its freshness check).

## Soon after

- [ ] **10. Restore drill** into a throwaway Supabase branch ([restore.md](restore.md)). Then re-read the privacy retention sentence ([../privacy-review.md](../privacy-review.md), "Pending item").
- [ ] **11. Dependabot** ([github-settings.md](github-settings.md)).
- [ ] **12. Yearly**: the review list in [releases.md](releases.md).

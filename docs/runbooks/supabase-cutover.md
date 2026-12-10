# Supabase sign-in cutover

How the app moved from Netlify Identity to Supabase Auth, and what the Supabase project needs. The design is in [../auth.md](../auth.md). The Netlify functions this runbook mentions are gone; git keeps them.

## Prerequisites (a person does these; code cannot)

1. Create a Supabase project. Enable the **Google** provider with a Google Cloud OAuth client of type *Web application* (authorized origins: the production URL and `http://localhost:8888`; leave "Skip nonce check" off).
2. Enable the **Email** provider, keep **"Confirm email" on**, and put `{{ .Token }}` in the "Magic Link" template (a code, not only a link). The app never uses passwords; the guard confirms the address with Supabase before it binds, so an unconfirmed password sign-up cannot take over an enrolled address, but leave nothing to chance and keep confirmation on. Also keep **"Link accounts with the same verified email"** on (Authentication, Settings), so Google and a code give one user; otherwise the second sign-in gets `409`. Set up a **custom SMTP sender**: the built-in one is limited to a few emails an hour. The sign-in screen submits the code when its last digit is typed, so `VITE_OTP_LENGTH` (a frontend build variable, default 6, accepted range 6 to 10, anything else ignored) **must equal** Supabase's Authentication, Email OTP length; check the live setting and set the variable in Netlify to match, or nobody can sign in with a code.
3. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_GOOGLE_CLIENT_ID` (build time) in Netlify before deploying.
4. Each `allowed_users.email` must equal the address of the Google account or inbox the person uses.

## Order of operations at the cutover (historical: a hard cutover, old tokens stopped working at deploy)

1. Back up the database. **Rehearse the remap on a copy first** (a Supabase branch): bind a test row from an old id and check nothing is left on the old id. The remap transaction (`SET CONSTRAINTS ALL DEFERRED` plus the updates) is exercised in the tests, and a failure would be a `500` on every person's first sign-in.
2. Set the build environment variables, then deploy.
3. Each enrolled person signs in once (Google or a code) with their enrolled email: their id is bound or remapped automatically.
4. The person who owns the history logged before sign-in runs, once: first `node scripts/admin/claim-null-sessions.ts --email <email> --dry-run` to see the count and the name, then without `--dry-run` (needs `DATABASE_URL`). It cannot be undone, so take a backup before it. Sessions with no owner are not shown to anyone until then; a second run reports 0.
5. Check on a real phone (installed app): Google sign-in, the email code, sign-out, and signing in as the other person with no trace of the first. Then switch off Netlify Identity for the site. Deploy previews are off; do not enable them without adding their origins to the Google client.

## Rollback

Possible only **before Netlify Identity is switched off** (the previous build accepts only Netlify tokens, and people sign in with their old password again): redeploy the previous build (the last one that used the Netlify functions: a `git revert` of their removal), then for each person, in one transaction that starts with `SET CONSTRAINTS ALL DEFERRED`, move every table with a `user_id` column back (the list inside `enrollment()`: `sessions`, `schedules`, `schedule_history`, `preferences`, `blocks`, `session_notes`) (`UPDATE <table> SET user_id = <previous_user_id> WHERE user_id = <user_id>`), then `UPDATE allowed_users SET user_id = previous_user_id, previous_user_id = NULL WHERE id = <id>` (historical: written when the key was a slug; use the person's `id` now). **Since migration 002** the foreign key `allowed_users_user_id_fkey` (to `auth.users`) refuses a Netlify id, so run `ALTER TABLE allowed_users DROP CONSTRAINT allowed_users_user_id_fkey;` first (the same key makes the Supabase dashboard refuse to delete a user who is bound to a row: release the row first, step 10).

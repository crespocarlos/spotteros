# Supabase sign-in cutover

How the app moved from Netlify Identity to Supabase Auth, and what the Supabase project needs. Design: [../auth.md](../auth.md). The Netlify functions mentioned here are gone; git keeps them.

## Prerequisites

A person does these; code cannot.

1. Create a Supabase project. Enable the **Google** provider with a Google Cloud OAuth client of type *Web application*. Authorized origins: the production URL and `http://localhost:8888`. Leave "Skip nonce check" off.
2. Enable the **Email** provider and keep **"Confirm email" on**. Put `{{ .Token }}` in the "Magic Link" template (a code, not only a link). The app never uses passwords, and the guard confirms the address with Supabase before it binds, so an unconfirmed password sign-up cannot take over an enrolled address. Keep confirmation on anyway.
3. Keep **"Link accounts with the same verified email"** on (Authentication, Settings), so Google and a code give one user. Otherwise the second sign-in gets `409`.
4. Set up a **custom SMTP sender**: the built-in one is limited to a few emails an hour.
5. Set `VITE_OTP_LENGTH` to Supabase's Authentication, Email OTP length. The sign-in screen submits the code when its last digit is typed. The variable is a frontend build variable (default 6, accepted range 6 to 10, anything else ignored). If the two differ, nobody can sign in with a code.
6. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_GOOGLE_CLIENT_ID` (build time) in Netlify before deploying.
7. Each `allowed_users.email` must equal the address of the Google account or inbox the person uses.

## Cutover order

Historical: a hard cutover. Old tokens stopped working at deploy.

1. Back up the database. **Rehearse the remap on a copy first** (a Supabase branch): bind a test row from an old id and check nothing is left on the old id. The tests exercise the remap transaction (`SET CONSTRAINTS ALL DEFERRED` plus the updates). A failure would be a `500` on every person's first sign-in.
2. Set the build environment variables, then deploy.
3. Each enrolled person signs in once (Google or a code) with their enrolled email. Their id is bound or remapped automatically.
4. The person who owns the history logged before sign-in runs this once. It cannot be undone, so back up first. Sessions with no owner are shown to nobody until then. A second run reports 0.
   ```bash
   node scripts/admin/claim-null-sessions.ts --email <email> --dry-run   # shows the count and the name
   node scripts/admin/claim-null-sessions.ts --email <email>             # needs DATABASE_URL
   ```
5. Check on a real phone (installed app): Google sign-in, the email code, sign-out, and signing in as the other person with no trace of the first. Then switch off Netlify Identity for the site. Deploy previews are off; do not enable them without adding their origins to the Google client.

## Rollback

Possible only **before Netlify Identity is switched off**. The previous build accepts only Netlify tokens, and people sign in with their old password again.

1. Redeploy the previous build: the last one that used the Netlify functions (a `git revert` of their removal).
2. Run `ALTER TABLE allowed_users DROP CONSTRAINT allowed_users_user_id_fkey;`. Since migration 002 that foreign key (to `auth.users`) refuses a Netlify id. The same key makes the Supabase dashboard refuse to delete a user bound to a row: release the row first (`node scripts/admin/release.ts <person>`, [enrollment.md](enrollment.md), "Change or remove a person").
3. For each person, in one transaction that starts with `SET CONSTRAINTS ALL DEFERRED`, move every table with a `user_id` column back (the list inside `enrollment()`: `sessions`, `schedules`, `schedule_history`, `preferences`, `blocks`, `session_notes`):
   ```sql
   UPDATE <table> SET user_id = <previous_user_id> WHERE user_id = <user_id>;
   UPDATE allowed_users SET user_id = previous_user_id, previous_user_id = NULL WHERE id = <id>;
   ```
   The last statement was written when the key was a slug; use the person's `id` now.

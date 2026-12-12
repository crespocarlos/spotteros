# Authentication (Supabase)

People sign in with an emailed code or, when the deployment offers it, with Google (Google Identity Services in the page, no redirect, so it works in an installed iPhone app). Both give a Supabase access token. There is no server of our own: the frontend calls Supabase with the token and Postgres decides who the person is and what they see ([rls.md](rls.md)).

## Google sign-in is optional

`VITE_GOOGLE_CLIENT_ID` is the switch. Unset (or blank), the build has no Google sign-in: the sign-in screen offers the emailed code alone, no Google script is loaded, the privacy notice leaves Google out, and the terms version carries a digest for that notice (`noticeDigest`, `frontend/operator-config.ts`), so switching Google on or off later asks everyone to accept again. `npm run doctor` reports "Google sign-in off" as info. Set, the button is drawn, and Supabase needs its Google provider on with the same OAuth client ([runbooks/supabase-cutover.md](runbooks/supabase-cutover.md)): the client id alone is the switch because the app cannot read the Supabase provider settings, and with the provider off a Google sign-in fails with "Try again, or use an email code". The Content Security Policy keeps the Google origins either way: a build without Google never uses them.

## Enrollment binding

- `enrollment()` (`db/migrations/000_schema_v1.sql`) finds the `allowed_users` row by id, then by email (case-insensitive, trimmed; Gmail dots and plus-aliases are not equal). `app_metadata.provider` must be `google` or `email`. `user_metadata` is editable by the person and never trusted.
- Before it binds or remaps a row by email, it reads `auth.users` and `auth.identities`: `email_confirmed_at` must be set and, for Google, the identity's `email_verified` true. Otherwise it returns `email_not_verified` and writes nothing. A person already bound by id is not checked again.
- The first call of an enrolled person sets `allowed_users.user_id` and creates their empty `preferences` row. A row bound to an older id (Netlify Identity) has its data moved to the new id in the same transaction; the old id stays in `previous_user_id`. A test fails if a table with a `user_id` column is missing from the move. A removed row is never bound.
- A row bound to a live account answers `account_conflict` to any other sign-in with the same email. To let the new sign-in in, run `node scripts/admin/release.ts <person>` ([runbooks/people.md](runbooks/people.md)); the next sign-in takes the row.

## What the app does with the result

- A rejected token is refreshed once and retried by `data.ts`. Still rejected: sign out, keep local progress. Only an explicit sign-out or a different person signing in clears it.
- Supabase unreachable or a server error: keep the session, offer a retry (`auth_unavailable`).
- Not on the list is `unknown`, removed is `removed`, plus `email_not_verified` and `account_conflict`. Each screen shows the signed-in address and "Use a different account".

## Frontend

- `frontend/src/auth.ts` wraps the client from `frontend/src/supabase.ts` and registers it with `frontend/src/data.ts`, the one module every read and write goes through.
- The client is `@supabase/auth-js` and `@supabase/postgrest-js` behind the `DataClient` type. Sessions live under `sb-<project-ref>-auth-token`.
- `googleSignIn.ts` (a lazy chunk, loaded when the sign-in screen draws and left out of a build without Google: `googleSignInOn.ts`) sends the SHA-256 of a random nonce to Google and the raw nonce to Supabase.
- `utils/storage.ts` (`clearUserData`, `syncUserData`) clears stored progress and the schedule cache on sign-out and when a different person signs in. The service worker caches no data.

## Terms, invites, leaving

- Terms: a person on the list accepts the current privacy-notice version once (`accept_terms(version)`). The version is the template's month (`TEMPLATE_TERMS_VERSION` in `frontend/src/constants/copy.ts`) plus, when the deployment's operator facts differ from the template's, a fingerprint of them; a build whose version differs from the stored one asks again. The notice is public at `#/privacy`.
- Invites: an address not on the list can redeem a one-use code (`redeem_invite`, made with `scripts/admin/invite.ts`). Abuse limits: [runbooks/security.md](runbooks/security.md).
- Invite first: the invite is checked before the account exists. On the sign-in screen, "I have an invite code" takes the code; `frontend/src/inviteFirst.ts` calls `reserve_invite(code, email)` as `anon` with the typed address (for Google, the `email` claim of the ID token, decoded without verification) and only then calls `signInWithOtp` or `signInWithIdToken`. A valid code reserves the lowercased address for one hour and is not consumed. Supabase then runs the **Before User Created** hook, `hook_before_user_created(event)`: it answers `{}` for an address with a live `allowed_users` row or an unexpired reservation whose invite is still open, and otherwise `{ "error": { "http_code": 403, "message": "This app is invite-only: enter your invite code first" } }`. The app maps that message to the `invite_required` kind and opens the invite field. The hook runs only when an account is created, so existing accounts and people enrolled by hand sign in as before. After sign-in the code (kept in `sessionStorage` for the tab) is filled in on the "isn't on the list" screen and `redeem_invite` consumes it, as before. `shouldCreateUser` stays true: the hook is the gate. The owner switches the hook on in the dashboard ([runbooks/launch.md](runbooks/launch.md)); until then sign-up stays open.
- Leaving: Settings calls `export_my_data()` and `delete_my_account()`. After a delete the app signs out and clears every stored key and cache.

## Local development

Put `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` (see `.env.example`) and run `npm run dev`. For Google sign-in, also set `VITE_GOOGLE_CLIENT_ID` and add `http://localhost:5173` to the Google client's authorized origins. Tests: `npm run test:db` (`db/tests/enrollment.test.ts`, with the auth stub), `npm run test:frontend`, `npm run test:ui`.

Project setup (providers, SMTP) and the Netlify Identity cutover: [runbooks/supabase-cutover.md](runbooks/supabase-cutover.md).

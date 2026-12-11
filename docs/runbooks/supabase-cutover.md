# Supabase setup

What the Supabase project needs. Design: [../auth.md](../auth.md). Settings that harden sign-up: [security.md](security.md).

## Settings

1. Create a project. Enable the **Google** provider with a Google Cloud OAuth client of type *Web application*. Authorized origins: the production URL and `http://localhost:5173` (the dev server). Leave "Skip nonce check" off.
2. Enable the **Email** provider and keep **"Confirm email" on**. Put `{{ .Token }}` in the "Magic Link" template (a code, not only a link). The guard confirms the address with Supabase before it binds, so an unconfirmed password sign-up cannot take over an enrolled address.
3. Keep **"Link accounts with the same verified email"** on (Authentication, Settings), so Google and a code give one user. Otherwise the second sign-in gets `409`.
4. Set a **custom SMTP sender**: the built-in one is limited to a few emails an hour.
5. Set `VITE_OTP_LENGTH` to Supabase's Authentication, Email OTP length. If the two differ, nobody can sign in with a code.
6. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `VITE_GOOGLE_CLIENT_ID` in Netlify before deploying.
7. Each `allowed_users.email` must equal the address of the Google account or inbox the person uses.
8. **LAUNCH-BLOCKING, after the first deploy** (the function comes with migration 019): Authentication, Hooks, add **Before User Created**, type Postgres, function `public.hook_before_user_created`. It refuses a new account unless the address is on the list or was reserved with an invite code on the sign-in screen ([../auth.md](../auth.md)). Until it is on, anyone with the anon key can create accounts. `npm run doctor` cannot see it.

Deploy previews are off. Add their origins to the Google client before enabling them.

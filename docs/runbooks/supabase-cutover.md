# Supabase setup

What the Supabase project needs: the detail of steps 3 and 5 of [../self-hosting.md](../self-hosting.md#steps). Design: [../auth.md](../auth.md). Settings that harden sign-up: [security.md](security.md).

## Settings

1. Create a project. **Optional, for Google sign-in only:** enable the **Google** provider with a Google Cloud OAuth client of type *Web application*. Authorized origins: the production URL and `http://localhost:5173` (the dev server). Leave "Skip nonce check" off. Without Google, skip this step and leave `VITE_GOOGLE_CLIENT_ID` unset: the sign-in screen offers the email code alone ([../auth.md](../auth.md#google-sign-in-is-optional)).
2. Enable the **Email** provider and keep **"Confirm email" on**. Put `{{ .Token }}` in the "Magic Link" template (a code, not only a link). The guard confirms the address with Supabase before it binds, so an unconfirmed password sign-up cannot take over an enrolled address.
3. Keep **"Link accounts with the same verified email"** on (Authentication, Settings), so Google and a code give one user. Otherwise the second sign-in is a second account, which the list refuses with `account_conflict` ([../auth.md](../auth.md)). Linking joins only verified addresses: both sign-ins the app offers verify the address (the emailed code, Google's verified email), and with "Confirm email" on (step 2) an account made any other way stays unconfirmed, so it is never attached to someone's account. This is the one place that decides the setting.
4. Set a **custom SMTP sender**: the built-in one is limited to a few emails an hour.
5. Set `VITE_OTP_LENGTH` to Supabase's Authentication, Email OTP length. If the two differ, nobody can sign in with a code.
6. Set the project's values in Netlify before deploying: the rows of [../self-hosting.md](../self-hosting.md#variables) that say Netlify (`VITE_GOOGLE_CLIENT_ID` only with Google, the client of step 1).
7. Each `allowed_users.email` must equal the address of the Google account or inbox the person uses.
8. **LAUNCH-BLOCKING, after the first migration** (the function comes with migration 019): Authentication, Hooks, add **Before User Created**, type Postgres, function `public.hook_before_user_created`. It refuses a new account unless the address is on the list or was reserved with an invite code on the sign-in screen ([../auth.md](../auth.md)). Until it is on, anyone with the anon key can create accounts. `npm run doctor` cannot see it.

Deploy previews are off. With Google, add their origins to the Google client before enabling them.

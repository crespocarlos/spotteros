# Supabase setup

The one checklist of Supabase dashboard settings: the detail of steps 3 and 5 of [../self-hosting.md](../self-hosting.md#steps). Every other page links here. Design: [../auth.md](../auth.md).

## Settings

1. Create a project. **Optional, for Google sign-in only:** enable the **Google** provider with a Google Cloud OAuth client of type *Web application*. Authorized origins: the production URL and `http://localhost:5173` (the dev server). Leave "Skip nonce check" off. Without Google, skip this step and leave `VITE_GOOGLE_CLIENT_ID` unset: the sign-in screen offers the email code alone ([../auth.md](../auth.md#google-sign-in-is-optional)).
2. Enable the **Email** provider and keep **"Confirm email" on**. Put `{{ .Token }}` in the "Magic Link" template (a code, not only a link). The guard confirms the address with Supabase before it binds, so an unconfirmed password sign-up cannot take over an enrolled address.
3. Keep **"Link accounts with the same verified email"** on (Authentication, Settings), so Google and a code give one user. Otherwise the second sign-in is a second account, which the list refuses with `account_conflict` ([../auth.md](../auth.md)). Linking joins only verified addresses: both sign-ins the app offers verify the address (the emailed code, Google's verified email), and with "Confirm email" on (step 2) an account made any other way stays unconfirmed, so it is never attached to someone's account. This is the one place that decides the setting.
4. Set a **custom SMTP sender** (Authentication, Providers, Email): the built-in one is limited to a few emails an hour ([why to start it first](../self-hosting.md#you-need)).
5. Set `VITE_OTP_LENGTH` to Supabase's Authentication, Email OTP length. If the two differ, nobody can sign in with a code.
6. Set the project's values in Netlify before deploying: the rows of [../self-hosting.md](../self-hosting.md#variables) that say Netlify (`VITE_GOOGLE_CLIENT_ID` only with Google, the client of step 1).
7. Each `allowed_users.email` must equal the address of the Google account or inbox the person uses.
8. **LAUNCH-BLOCKING, after the first migration** (the function comes with migration 019): Authentication, Hooks, add **Before User Created**, type Postgres, function `public.hook_before_user_created`. It refuses a new account unless the address is on the list or was reserved with an invite code on the sign-in screen ([../auth.md](../auth.md), [security.md](security.md#bound-account-creation)). Until it is on, anyone with the anon key can create accounts. Do not turn off "Allow new users to sign up" instead: invitees could not sign up at all.

**Check with doctor:** with a Supabase personal access token in the shell, `SUPABASE_ACCESS_TOKEN=... npm run doctor -- --prod` reads the project's auth settings (read only, through the Management API) and warns on each of these that is wrong: "Confirm email" off or the Email provider off (step 2), no custom SMTP sender (step 4), an Email OTP length that differs from `VITE_OTP_LENGTH` (step 5), the Before User Created hook off or not `public.hook_before_user_created`, and sign-ups turned off (step 8). It cannot see the email template, linked accounts or the Google provider. Without the token it prints one info line ([the variable](../self-hosting.md#variables)).

Deploy previews are off. With Google, add their origins to the Google client before enabling them.

## Harden sign-up

First check steps 2 to 5 of [Settings](#settings) (SMTP, "Confirm email", OTP length, linked accounts). Then these settings that bound abuse (why: [security.md](security.md#bound-account-creation)).

- Authentication, Providers, Email: a short **Email OTP expiry** (for example 10 minutes).
- Authentication, Rate Limits: lower "emails sent" and "sign-ins and sign-ups" per hour to the size of your circle.
- Authentication, Attack Protection: **CAPTCHA** if strangers find the page.
- Authentication, URL Configuration (the redirect URLs): only your own origin(s).
- Providers, Google (with Google sign-in): **Production** publishing status and only your own authorized origins.
- Realtime off (nothing uses it; the CSP has no `wss:`).

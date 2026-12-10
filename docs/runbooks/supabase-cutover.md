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

Deploy previews are off. Add their origins to the Google client before enabling them.

## Claim sessions that have no owner

Sessions logged before sign-in belong to nobody and are shown to nobody. The person who owns that history runs this once. It cannot be undone: back up first. A second run reports 0.

```bash
node scripts/admin/claim-null-sessions.ts --email <email> --dry-run   # shows the count and the name
node scripts/admin/claim-null-sessions.ts --email <email>             # needs DATABASE_URL
```
